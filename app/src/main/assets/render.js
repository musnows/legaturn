import { numbered, systemXml, keyName } from './score.js'

function svg(parent, tag, attrs, value) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key, val] of Object.entries(attrs)) el.setAttribute(key, val)
    if (value !== undefined) el.textContent = value
    parent.appendChild(el)
    return el
}

function label(parent, x, y, value, cls, size) {
    return svg(parent, 'text', { x, y, 'text-anchor': 'middle', class: cls, 'font-size': size }, value)
}

function line(parent, x1, y1, x2, y2, color, width = 1) {
    svg(parent, 'line', { x1, y1, x2, y2, stroke: color, 'stroke-width': width })
}

function annotate(container, note, x, y, options, font = 14) {
    if (!options.fingers || note.rest) return
    const value = options.edits[note.id] ?? note.finger
    if (value) {
        const mark = label(container, x, y, value, note.hand === 1 ? 'finger' : 'finger left', font)
        mark.style.fontSize = font + 'px'
        mark.dataset.note = note.id
    }
}

function bindNote(element, note, x) {
    element.dataset.note = note.id
    element.dataset.at = note.measure + ':' + note.beat
    element.dataset.x = x
    element.setAttribute('data-action', 'note')
}

function measureLabel(container, m, x, y) {
    const el = label(container, x, y, m.index + 1, 'num', 13)
    el.dataset.measure = m.index
    el.dataset.action = 'measure'
}

function hitArea(container, m, x, y, width, height) {
    const rect = svg(container, 'rect', {
        x,
        y,
        width,
        height,
        fill: 'transparent',
        'data-action': 'measure',
        'data-measure': m.index,
    })
    container.insertBefore(rect, container.firstChild)
}

function groups(notes) {
    const grouped = new Map()
    for (const note of notes) {
        if (!grouped.has(note.beat)) grouped.set(note.beat, [])
        grouped.get(note.beat).push(note)
    }
    return Array.from(grouped.values()).sort((a, b) => a[0].beat - b[0].beat)
}

function drawDigits(parent, chord, x, center, m, options, width) {
    const box = svg(parent, 'g', {})
    const sorted = chord.slice().sort((a, b) => b.midi - a.midi)
    const first = sorted[0]
    const stacked = sorted.length > 1
    const spacing = options.spacing
    const font = Math.min((stacked ? 21 : 27) * spacing, width * 0.86, (72 * spacing) / sorted.length)
    const rowHeight = font * 1.08
    const high = center - ((sorted.length - 1) * rowHeight) / 2
    const low = center + ((sorted.length - 1) * rowHeight) / 2
    const lines = Math.max(0, ['quarter', 'eighth', '16th', '32nd', '64th'].indexOf(first.type))
    sorted.forEach((note, i) => {
        const y = high + i * rowHeight
        const g = svg(box, 'g', { class: 'note' })
        bindNote(g, note, x)
        const { label: digit, octave } = note.rest ? { label: '0', octave: 0 } : numbered(note, m.fifths)
        label(g, x, y + font * 0.35, digit, 'digit', font)
        const outer = octave > 0 ? i === 0 : i === sorted.length - 1
        for (let d = 0; d < Math.abs(octave); d++) {
            const offset = outer ? font * 0.53 + d * 5 + (octave < 0 ? lines * 4 : 0) : d * 4
            svg(g, 'circle', {
                cx: outer ? x : x - font * 0.56,
                cy: y - Math.sign(octave) * offset,
                r: 1.65,
            })
        }
        const offset = ((sorted.length - 1) / 2 - i) * 12 * spacing
        annotate(
            g,
            note,
            x + offset,
            first.hand === 1 ? center - 39 * spacing : center + 57 * spacing,
            options,
            15 * spacing,
        )
    })
    for (let j = 0; j < lines; j++) {
        const y = low + font * 0.49 + j * 4
        const len = Math.min(width * first.duration * 0.44, width * 0.42)
        line(box, x - len, y, x + len, y, '#283c35', 1.7)
    }
    for (let d = 0; d < first.dots && first.duration < 2; d++) {
        svg(box, 'circle', { cx: x + font * 0.5 + d * 5, cy: center, r: 1.8, fill: '#283c35' })
    }
    for (let j = 1; j < Math.floor(first.duration + 0.001); j++) {
        const mid = x + j * width
        line(box, mid - 7, center, mid + 7, center, '#283c35', 1.8)
    }
}

export function drawNumber(part, measures, options) {
    const available = options.width / Math.max(1, options.height)
    const spacing = Math.min(1.55, Math.max(1, (measures.length / available) * 1.1))
    options.spacing = spacing
    const ideal = Math.max(250, Math.min(620, (available * 235) / measures.length))
    const widths = measures.map((m) =>
        Math.max(
            ideal,
            Math.max(...[1, 2].map((h) => groups(m.notes.filter((n) => n.hand === h)).length)) * 40,
        ),
    )
    const width = widths.reduce((a, b) => a + b, 0) + 18
    const height = 250 * spacing
    const root = svg(part, 'svg', {
        viewBox: '0 0 ' + width + ' ' + height,
        preserveAspectRatio: 'xMidYMid meet',
    })
    const ties = new Map()
    let left = 9
    measures.forEach((m, i) => {
        const right = left + widths[i]
        const changed =
            i &&
            (m.beats !== measures[i - 1].beats ||
                m.unit !== measures[i - 1].unit ||
                m.fifths !== measures[i - 1].fifths)
        hitArea(root, m, left, 0, widths[i], height)
        measureLabel(root, m, left + 12, 21 * spacing)
        root.lastChild.style.fontSize = 14 * spacing + 'px'
        if (changed)
            label(
                root,
                left + widths[i] / 2,
                23,
                '1=' + keyName(m.fifths) + '  ' + m.beats + '/' + m.unit,
                'num',
                13,
            )
        for (const hand of [1, 2]) {
            const notes = m.notes.filter((n) => n.hand === hand)
            const center = (hand === 1 ? 78 : 171) * spacing
            const g = svg(root, 'g', { class: options.hand && options.hand !== hand ? 'inactive' : '' })
            if (i) line(g, left, center - 31 * spacing, left, center + 31 * spacing, '#aabbb4', 1.35)
            const unit = (widths[i] - 18) / m.length
            const starts = [...new Set(m.notes.map((n) => n.beat))].sort((a, b) => a - b)
            for (const chord of groups(notes)) {
                const beat = chord[0].beat
                const next = starts.find((b) => b > beat) ?? m.length
                const step = Math.min(1, next - beat)
                const x = left + 9 + (beat + step / 2) * unit
                const tieKey = hand + ':' + chord[0].voice
                if (chord.some((n) => n.tied)) {
                    const from = ties.get(tieKey) ?? left
                    const to = x - 10
                    const y = center - (chord.length > 1 ? 27 : 15) * spacing
                    svg(g, 'path', {
                        d:
                            'M' +
                            from +
                            ' ' +
                            y +
                            ' Q' +
                            (from + to) / 2 +
                            ' ' +
                            (y - 13) +
                            ' ' +
                            to +
                            ' ' +
                            y,
                        fill: 'none',
                        stroke: '#52685f',
                        'stroke-width': 1.5,
                    })
                    ties.delete(tieKey)
                }
                if (chord.some((n) => n.tie)) ties.set(tieKey, x + 10)
                drawDigits(g, chord, x, center, m, options, unit)
            }
        }
        left = right
    })
    for (const [key, from] of ties) {
        const y = (key.startsWith('1:') ? 57 : 144) * spacing
        svg(root, 'path', {
            d:
                'M' +
                from +
                ' ' +
                y +
                ' Q' +
                (from + width) / 2 +
                ' ' +
                (y - 12) +
                ' ' +
                (width - 3) +
                ' ' +
                y,
            fill: 'none',
            stroke: '#52685f',
            'stroke-width': 1.5,
        })
    }
    return root
}

export async function drawStaff(part, measures, options) {
    const host = document.createElement('div')
    host.style.cssText = 'position:absolute;left:-20000px;width:1600px;visibility:hidden'
    document.body.appendChild(host)
    try {
        const display = new opensheetmusicdisplay.OpenSheetMusicDisplay(host, {
            backend: 'svg',
            autoResize: false,
            renderSingleHorizontalStaffline: true,
            drawTitle: false,
            drawCredits: false,
            drawComposer: false,
            drawFingerings: false,
            drawPartNames: false,
            drawMeasureNumbers: false,
            drawLyrics: false,
            disableCursor: true,
        })
        await display.load(systemXml(measures))
        display.render()
        const root = host.querySelector('svg')
        const bounds = root.getBBox()
        const top = bounds.y - 40
        const height = bounds.height + 78
        root.setAttribute('viewBox', [bounds.x - 6, top, bounds.width + 12, height].join(' '))
        root.removeAttribute('width')
        root.removeAttribute('height')
        root.style.cssText = ''
        root.querySelectorAll('*').forEach((el) => (el.style.pointerEvents = 'none'))
        const list = display.GraphicSheet.MeasureList
        measures.forEach((m, i) => {
            const staffs = list[i]
            const start = staffs[0].PositionAndShape.AbsolutePosition.x * 10
            const next =
                list[i + 1]?.[0].PositionAndShape.AbsolutePosition.x * 10 || bounds.x + bounds.width
            hitArea(root, m, start, top, next - start, height)
            measureLabel(root, m, start + 10, top + 17)
            for (const [s, staff] of staffs.entries()) {
                for (const entry of staff.staffEntries) {
                    for (const voice of entry.graphicalVoiceEntries) {
                        const graph = voice.notes.filter((g) => !g.sourceNote.isRest())
                        if (!graph.length && voice.notes.length && options.mode === 'auto') {
                            const rest = voice.notes[0]
                            const beat = rest.sourceNote.ParentVoiceEntry.Timestamp.RealValue * 4
                            const note = m.notes.find(
                                (n) => n.rest && n.staff === s + 1 && Math.abs(n.beat - beat) < 0.0001,
                            )
                            const group = note && rest.getSVGGElement()
                            if (group) {
                                const box = group.getBBox()
                                bindNote(group, note, box.x + box.width / 2)
                            }
                        }
                        if (!graph.length) continue
                        const source = graph[0].sourceNote.ParentVoiceEntry
                        const beat = source.Timestamp.RealValue * 4
                        const sameBeat = m.notes.filter(
                            (n) => !n.rest && n.staff === s + 1 && Math.abs(n.beat - beat) < 0.0001,
                        )
                        const notes = sameBeat
                            .filter(
                                (n) =>
                                    !n.voice ||
                                    n.voice === source.ParentVoice.VoiceId ||
                                    sameBeat.length === graph.length,
                            )
                            .sort((a, b) => a.midi - b.midi)
                        const heads = Array.from(graph[0].getNoteheadSVGs()).sort(
                            (a, b) => b.getBBox().y - a.getBBox().y,
                        )
                        const group = graph[0].getSVGGElement()
                        if (!group || !notes.length) continue
                        if (options.hand && options.hand !== notes[0].hand) group.classList.add('inactive')
                        notes.forEach((note, j) => {
                            const head = heads[j] || group
                            const rect = head.getBBox()
                            const x = rect.x + rect.width / 2
                            bindNote(head, note, x)
                            const hit = svg(root, 'rect', {
                                x: x - 8,
                                y: rect.y - 2,
                                width: 16,
                                height: rect.height + 4,
                                fill: 'transparent',
                            })
                            hit.dataset.note = note.id
                            hit.dataset.action = 'note'
                            if (!options.hand || options.hand === note.hand) {
                                annotate(
                                    root,
                                    note,
                                    x + (j - (notes.length - 1) / 2) * 12,
                                    note.hand === 1 ? top + 33 : top + height - 12,
                                    options,
                                    14,
                                )
                            }
                        })
                    }
                }
            }
        })
        part.appendChild(root)
        return root
    } finally {
        host.remove()
    }
}

export function highlight(root, event, marks) {
    root.querySelectorAll('.cursor').forEach((n) => n.remove())
    const current = event?.measure + ':' + event?.beat
    let x = null
    for (const el of root.querySelectorAll('[data-at]')) {
        el.classList.remove('correct', 'wrong', 'missed', 'uncertain', 'current')
        const mark = marks.get(el.dataset.note)
        if (mark) el.classList.add(mark)
        if (el.dataset.at === current) {
            x = +el.dataset.x
            if (!mark) el.classList.add('current')
        }
    }
    for (const el of root.querySelectorAll('.num[data-measure]')) {
        el.classList.toggle('active', +el.dataset.measure === event?.measure)
    }
    if (x !== null) {
        const box = root.viewBox.baseVal
        const cursor = svg(root, 'rect', {
            x: x - 15,
            y: box.y + 6,
            width: 30,
            height: box.height - 12,
            rx: 8,
            fill: '#d9f3e9',
            class: 'cursor',
            'pointer-events': 'none',
        })
        root.insertBefore(cursor, root.firstChild)
    }
}
