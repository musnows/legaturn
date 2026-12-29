const natural = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const tones = Object.keys(natural)
const text = (node, selector, fallback = '') => node.querySelector(selector)?.textContent.trim() || fallback
export const pitchName = (midi) =>
    ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][midi % 12] +
    (Math.floor(midi / 12) - 1)
export const keyName = (fifths) =>
    ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'][fifths + 7]

export function numbered(note, fifths) {
    const tonic = keyName(fifths)
    const root = tones.indexOf(tonic[0])
    const rootPitch = natural[tonic[0]] + (tonic[1] === '♯' ? 1 : tonic[1] === '♭' ? -1 : 0)
    const position = tones.indexOf(note.step) - root + (note.octave - 4) * 7
    const degree = ((position % 7) + 7) % 7
    const octave = Math.floor(position / 7)
    const delta = note.midi - (60 + rootPitch + octave * 12 + natural[tones[degree]])
    const sign = delta > 0 ? '♯'.repeat(delta) : '♭'.repeat(-delta)
    return { label: sign + (degree + 1), octave }
}

function parseMeasure(node, index, context, start) {
    const number = index + 1
    const fail = (message) => {
        throw new Error('第 ' + number + ' 小节' + message)
    }
    const notes = []
    let time = 0,
        previous = 0,
        length = 0
    for (const item of node.children) {
        const tag = item.localName
        if (tag === 'attributes') {
            for (const attr of item.children) {
                const key = attr.localName + (attr.getAttribute('number') || '')
                context.attrs[key] = attr
            }
            context.divisions = +text(item, 'divisions', context.divisions)
            context.fifths = +text(item, 'key fifths', context.fifths)
            context.beats = +text(item, 'time beats', context.beats)
            context.unit = +text(item, 'time beat-type', context.unit)
            if (
                !(context.divisions > 0 && context.beats > 0 && context.unit > 0 && keyName(context.fifths))
            )
                fail('的调号或拍号无效')
            continue
        }
        if (!['backup', 'forward', 'note'].includes(tag) || item.querySelector('grace')) continue
        const duration = +text(item, 'duration') / context.divisions
        if (!Number.isFinite(duration) || duration <= 0) fail('的时值无效')
        if (tag !== 'note') {
            time += tag === 'backup' ? -duration : duration
            if (time < -0.0001) fail('的声部起点越界')
            length = Math.max(length, time)
            continue
        }
        const chord = !!item.querySelector('chord')
        if (!chord) previous = time
        const voice = +text(item, 'voice')
        const staff = +text(item, 'staff', voice === 2 ? 2 : 1)
        const hand = voice ? (voice % 2 ? 1 : 2) : staff
        const step = text(item, 'pitch step')
        const octave = +text(item, 'pitch octave')
        const rest = !!item.querySelector('rest')
        const midi = rest ? null : natural[step] + +text(item, 'pitch alter') + (octave + 1) * 12
        if (!rest && (!Number.isInteger(midi) || midi < 21 || midi > 108)) fail('有超出钢琴范围的音')
        const beat = Math.round(previous * 100000) / 100000
        const finger = text(item, 'technical fingering')
        notes.push({
            id: index + '-' + notes.length,
            measure: index,
            beat,
            time: start + beat,
            duration,
            hand,
            staff,
            voice,
            step,
            octave,
            midi,
            rest,
            type: text(item, 'type'),
            dots: item.querySelectorAll('dot').length,
            finger: /^[1-5]$/.test(finger) ? finger : '',
            tied: !!item.querySelector('tie[type="stop"], tied[type="stop"]'),
            tie: !!item.querySelector('tie[type="start"], tied[type="start"]'),
        })
        if (!chord) time += duration
        length = Math.max(length, previous + duration)
    }
    if (length <= 0 || length > 256) fail('缺少可用的音符或休止符')
    return { ...context, attrs: { ...context.attrs }, index, node, start, notes, length }
}

export function parseScore(xml) {
    if (/<!ENTITY/i.test(xml)) throw new Error('曲谱中包含外部实体')
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'score-partwise') {
        throw new Error('请选择未压缩的 MusicXML 曲谱')
    }
    const parts = doc.querySelectorAll('score-partwise > part')
    if (parts.length !== 1) throw new Error('请导入单个钢琴分谱，左右手分属两个谱表')
    const context = { divisions: 1, beats: 4, unit: 4, fifths: 0, attrs: {} }
    const measures = []
    let start = 0
    for (const node of parts[0].querySelectorAll('measure')) {
        const measure = parseMeasure(node, measures.length, context, start)
        measures.push(measure)
        start += measure.length
    }
    const notes = measures.flatMap((m) => m.notes)
    if (!notes.some((n) => n.midi && !n.tied)) throw new Error('曲谱中没有可演奏的音符')
    return {
        title: text(doc, 'work-title') || text(doc, 'movement-title'),
        composer: text(doc, 'creator[type="composer"]'),
        measures,
        notes,
        byId: new Map(notes.map((note) => [note.id, note])),
    }
}

export function sequence(score, hand) {
    const events = []
    for (const m of score.measures) {
        const notes = m.notes.filter((n) => n.midi && !n.tied && (!hand || hand === n.hand))
        for (const note of notes.sort((a, b) => a.beat - b.beat)) {
            const last = events.at(-1)
            if (last && last.measure === m.index && last.beat === note.beat) last.notes.push(note)
            else events.push({ measure: m.index, beat: note.beat, time: note.time, notes: [note] })
        }
    }
    return events
}

// Slice a system with its inherited key, clefs and time for independent rendering.
export function systemXml(measures) {
    const root = document.implementation.createDocument(null, 'score-partwise').documentElement
    root.setAttribute('version', '4.0')
    const partList = root.appendChild(root.ownerDocument.createElement('part-list'))
    const entry = partList.appendChild(root.ownerDocument.createElement('score-part'))
    entry.setAttribute('id', 'P1')
    entry.appendChild(root.ownerDocument.createElement('part-name')).textContent = 'Piano'
    const part = root.appendChild(root.ownerDocument.createElement('part'))
    part.setAttribute('id', 'P1')
    for (const measure of measures) {
        const copy = part.appendChild(measure.node.cloneNode(true))
        copy.querySelectorAll('print, direction, barline, harmony, lyric, fingering, image').forEach((n) =>
            n.remove(),
        )
        copy.setAttribute('number', String(measure.index + 1))
        if (measure === measures[0]) {
            copy.querySelectorAll('attributes').forEach((n) => n.remove())
            const attrs = root.ownerDocument.createElement('attributes')
            for (const attr of Object.values(measure.attrs)) attrs.appendChild(attr.cloneNode(true))
            copy.prepend(attrs)
        }
    }
    return '<?xml version="1.0" encoding="UTF-8"?>' + new XMLSerializer().serializeToString(root)
}
