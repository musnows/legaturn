import { parseScore, sequence, keyName, pitchName } from './score.js'
import { drawNumber, drawStaff, highlight } from './render.js'
import { Follower, slots } from './follow.js'
import { Playback, tempos, nearestMark, parseTempo } from './playback.js'
import { importLinks } from './url-import.js'
import './vendor/spark-md5.min.js'

const $ = (selector) => document.querySelector(selector)
const paths = {
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M16 16l5 5',
    music: 'M9 17V5l11-2v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0M20 15a3.5 3 0 1 1-7 0 3.5 3 0 0 1 7 0',
    link: 'M9 15l6-6M10 6l2-2a5.66 5.66 0 0 1 8 8l-3 3a5.66 5.66 0 0 1-8 0M14 18l-2 2a5.66 5.66 0 0 1-8-8l3-3a5.66 5.66 0 0 1 8 0',
    file: 'M14 2H5v20h14V7zM14 2v6h5M9 13h6M9 17h4',
    book: 'M12 6Q7 2 2 5V20Q7 17 12 21Q17 17 22 20V5Q17 2 12 6V21',
    settings:
        'M4 6H12M16 6H20M4 18H8M12 18H20M4 12H6M10 12H20 M16 6a2 2 0 1 0 -4 0a2 2 0 1 0 4 0M10 12a2 2 0 1 0 -4 0a2 2 0 1 0 4 0M12 18a2 2 0 1 0 -4 0a2 2 0 1 0 4 0',
    wave: 'M3 10v4M7.5 6v12M12 3v18M16.5 7v10M21 10v4',
    down: 'M5 9l7 7 7-7',
    left: 'M15 5l-7 7 7 7',
    right: 'M9 5l7 7-7 7',
    hand: 'M6 13V6a1.6 1.6 0 0 1 3.2 0v5V3.8a1.6 1.6 0 0 1 3.2 0V11 5a1.6 1.6 0 0 1 3.2 0v7V8a1.6 1.6 0 0 1 3.2 0v7c0 8-9 9-13 4l-4-5c-1-2 1-3 2-2l2.2 2',
    x: 'M6 6l12 12M18 6L6 18',
    pause: 'M9 5v14M15 5v14',
    play: 'M6 4l13 8-13 8z',
    mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6',
}
function icon(el, key) {
    el.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
        paths[key] +
        '"/></svg>'
}
document.querySelectorAll('[data-icon]').forEach((el) => icon(el, el.dataset.icon))
const modes = {
    flow: ['连贯演奏', '标记错音和漏音，继续跟随演奏'],
    strict: ['纠错练习', '等待弹对，和弦支持单独补音'],
    advance: ['无差别继续', '识别到琴键就前进一步，和弦算一次，不检查对错'],
    auto: ['自动播放', '按设定的拍速自动走谱和翻页，无需麦克风'],
}
const sensitivities = ['LOW', 'STANDARD', 'HIGH']
const { strict, ...saved } = JSON.parse(localStorage.getItem('preferences') || '{}')
const options = {
    rows: 2,
    columns: 4,
    notation: 'number',
    hand: 0,
    mode: strict ? 'strict' : 'flow',
    sensitivity: 'STANDARD',
    rhythm: false,
    fingers: true,
    ...saved,
    bpm: parseTempo(saved.bpm) ?? 80,
}
const panel = $('#panel')
const libraryPage = $('#library-page')
const scoreList = $('.score-list')
const scoreQuery = $('#score-query')
const sheet = $('#sheet')
const bpmInput = $('#bpm')
const tempoSlider = $('#tempo-slider')
let score,
    record,
    tracker,
    database,
    listening = false
let generation = 0,
    micTimer,
    messageTimer
const attacks = new Set(),
    soft = new Set()

function listTitle(title, suffix) {
    return suffix ? title + '_' + suffix : title
}

function openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('piano-scores', 2)
        request.onupgradeneeded = (event) => {
            const store = event.oldVersion
                ? request.transaction.objectStore('library')
                : request.result.createObjectStore('library', { keyPath: 'id' })
            store.createIndex('md5', 'md5', { unique: true })
            store.createIndex('displayTitle', 'displayTitle', { unique: true })

            // Version 1 retained the decoded XML only. Preserve its IDs, saved edits and last-open pointer.
            const used = new Set()
            const rows = store.openCursor()
            rows.onsuccess = () => {
                const cursor = rows.result
                if (!cursor) return
                const item = cursor.value
                item.md5 = SparkMD5.ArrayBuffer.hash(new TextEncoder().encode(item.xml).buffer)
                let suffix = 0
                while (used.has(listTitle(item.title, suffix))) suffix++
                item.displayTitle = listTitle(item.title, suffix)
                used.add(item.displayTitle)
                cursor.update(item)
                cursor.continue()
            }
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
    })
}

function readScore(id) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction('library')
        const request = transaction.objectStore('library').get(id)
        transaction.oncomplete = () => resolve(request.result)
        transaction.onabort = () => reject(transaction.error || request.error)
    })
}

function message(value) {
    clearTimeout(messageTimer)
    $('#message').textContent = value
    $('#message').hidden = false
    messageTimer = setTimeout(() => ($('#message').hidden = true), 3500)
}

function status(title, detail = '') {
    $('#status').textContent = title
    $('#detail').textContent = detail
}

function currentMeasure() {
    return tracker.current?.measure ?? tracker.events.at(-1)?.measure ?? 0
}

function syncTempo() {
    const index = nearestMark(options.bpm)
    bpmInput.value = options.bpm
    tempoSlider.value = index
    tempoSlider.setAttribute('aria-valuetext', options.bpm + ' BPM')
    tempoSlider.style.setProperty('--at', (100 * index) / (tempos.length - 1) + '%')
}

function changeTempo(value) {
    const bpm = parseTempo(value)
    if (bpm === null) {
        syncTempo()
        message('拍速必须是 10–300 之间的整数（BPM）')
        return
    }
    if (bpm !== options.bpm) {
        options.bpm = bpm
        if (tracker instanceof Playback) tracker.setTempo(bpm)
        localStorage.setItem('preferences', JSON.stringify(options))
    }
    syncTempo()
}

tempoSlider.max = tempos.length - 1
for (const [index, bpm] of tempos.entries()) {
    const tick = document.createElement('span')
    if ([40, 60, 72, 120, 144, 208].includes(bpm)) tick.textContent = bpm
    tick.style.left = (100 * index) / (tempos.length - 1) + '%'
    $('#tempo-marks').appendChild(tick)
}
tempoSlider.oninput = () => changeTempo(tempos[tempoSlider.valueAsNumber])
tempoSlider.onclick = () => changeTempo(tempos[tempoSlider.valueAsNumber])
bpmInput.onfocus = () => bpmInput.select()
bpmInput.onblur = () => changeTempo(bpmInput.value)
bpmInput.onkeydown = (event) => {
    if (event.key === 'Escape') syncTempo()
    if (event.key === 'Enter' || event.key === 'Escape') bpmInput.blur()
}

function playbackControls() {
    const automatic = options.mode === 'auto'
    $('#tempo').hidden = !automatic
    $('footer').classList.toggle('auto', automatic)
    icon($('.status i'), automatic ? 'music' : 'wave')
    if (listening) return
    if (!automatic) {
        icon($('#listen i'), 'mic')
        $('#listen span').textContent = '开始练习'
        return
    }
    icon($('#listen i'), tracker?.running ? 'pause' : 'play')
    let action = '开始播放'
    if (tracker?.running) action = '暂停播放'
    else if (tracker && !tracker.current) action = '重新播放'
    else if (tracker?.anchor !== undefined) action = '继续播放'
    $('#listen span').textContent = action
}

function choices() {
    for (const [id, value] of [
        ['hands', options.hand],
        ['notation', options.notation],
    ]) {
        document.querySelectorAll('#' + id + ' button').forEach((el) => {
            el.classList.toggle('selected', el.dataset.value === String(value))
            el.setAttribute('aria-pressed', el.classList.contains('selected'))
        })
    }
    $('#mode span').textContent = modes[options.mode][0]
    icon($('#mode i'), options.mode === 'auto' ? 'play' : 'wave')
    playbackControls()
    syncTempo()
    $('#fingers').classList.toggle('selected', options.fingers)
    $('#listen').disabled = !score || !tracker.events.length
    localStorage.setItem('preferences', JSON.stringify(options))
}

function showPosition() {
    const index = currentMeasure()
    const m = score.measures[index]
    $('#progress').value = index + 1
    $('#position').textContent = '第 ' + (index + 1) + ' 小节'
    $('#total').textContent = score.measures.length
    $('#progress').style.setProperty('--at', (100 * index) / Math.max(1, score.measures.length - 1) + '%')
    $('#meter').textContent = '1=' + keyName(m.fifths) + '   ' + m.beats + '/' + m.unit
    $('#prev').disabled = index === 0
    const pageLength = options.rows * options.columns
    $('#next').disabled =
        Math.floor(index / pageLength) === Math.floor((score.measures.length - 1) / pageLength)
}

function refresh(reset = false) {
    if (!score) return
    showPosition()
    const { rows, columns } = options
    const count = rows === 1 ? columns / 2 : columns
    const starts = slots(currentMeasure(), rows, columns)
    if (reset) {
        generation++
        sheet.replaceChildren()
        sheet.classList.toggle('dense', rows >= 4)
        sheet.style.gridTemplateRows = 'repeat(' + rows + ',minmax(0,1fr))'
        for (let i = 0; i < rows; i++) {
            const row = document.createElement('div')
            row.className = 'row'
            for (let j = 0; j < (rows === 1 ? 2 : 1); j++) {
                const part = document.createElement('div')
                part.className = 'part'
                row.appendChild(part)
            }
            sheet.appendChild(row)
        }
    }
    sheet.querySelectorAll('.part').forEach((part, i) => {
        let start = starts[i]
        if (start >= score.measures.length && start >= rows * columns) start -= rows * columns
        if (part.dataset.start !== String(start)) renderPart(part, start, count, generation)
        else if (part.firstChild) highlight(part.firstChild, tracker.current, tracker.marks)
    })
}

async function renderPart(part, start, count, version) {
    part.dataset.start = start
    part.replaceChildren()
    const range = score.measures.slice(start, start + count)
    if (!range.length) return
    const target = document.createElement('div')
    const config = { ...options, edits: record.edits, width: part.clientWidth, height: part.clientHeight }
    let root
    try {
        root =
            options.notation === 'number'
                ? drawNumber(target, range, config)
                : await drawStaff(target, range, config)
    } catch (error) {
        console.error('Score rendering failed', error)
        if (version !== generation) return
        if (config.notation === 'number') {
            message('简谱排版失败，请检查曲谱文件')
            return
        }
        message('五线谱排版失败，已切换为简谱')
        options.notation = 'number'
        choices()
        refresh(true)
        return
    }
    if (version !== generation || part.dataset.start !== String(start)) return
    part.replaceChildren(root)
    if (config.notation === 'staff') {
        const box = root.viewBox.baseVal
        const scale = config.width / config.height / (box.width / box.height)
        root.style.transform = 'scaleX(' + Math.max(1, Math.min(1.24, scale)) + ')'
    }
    highlight(root, tracker.current, tracker.marks)
}

function seek(index, beat = 0) {
    if (!score) return
    stop()
    if (options.mode === 'auto') {
        tracker = new Playback(score, options.hand, index, beat, options.bpm, updatePlayback)
        choices()
        refresh(true)
        status('准备播放', '四分音符为一拍')
        return
    }
    const events = sequence(score, options.hand)
    const first = events.findIndex((e) => e.measure > index || (e.measure === index && e.beat >= beat))
    tracker = new Follower(events, first < 0 ? Math.max(0, events.length - 1) : first)
    choices()
    refresh(true)
    status(
        events.length ? '准备就绪' : '所选声部无音符',
        options.rhythm ? '节奏检查已开启' : '等待开始练习',
    )
}

function load(item, parsed = parseScore(item.xml)) {
    score = parsed
    record = item
    localStorage.setItem('last', item.id)
    $('#empty').hidden = true
    sheet.hidden = false
    $('#timeline').hidden = false
    $('#title').textContent = item.title
    $('#composer').textContent = score.composer
    $('#progress').max = score.measures.length
    seek(0)
}

async function storeScore(bytes, name, signal) {
    signal?.throwIfAborted()
    const md5 = SparkMD5.ArrayBuffer.hash(bytes)
    const xml = new TextDecoder().decode(bytes)
    const parsed = parseScore(xml)
    const title = parsed.title || name
    return new Promise((resolve, reject) => {
        // Serialize the identity check, title allocation and insert in one transaction.
        const transaction = database.transaction('library', 'readwrite')
        const store = transaction.objectStore('library')
        const duplicate = store.index('md5').get(md5)
        let result
        transaction.oncomplete = () => resolve(result)
        transaction.onabort = () => reject(new Error('保存失败，请检查可用存储空间'))
        duplicate.onsuccess = () => {
            if (duplicate.result) {
                result = { item: duplicate.result, added: false }
                return
            }
            reserveTitle(0)
        }

        function reserveTitle(suffix) {
            const displayTitle = listTitle(title, suffix)
            const lookup = store.index('displayTitle').getKey(displayTitle)
            lookup.onsuccess = () => {
                if (lookup.result !== undefined) return reserveTitle(suffix + 1)
                const item = { id: md5, md5, xml, title, displayTitle, edits: {} }
                store.add(item)
                result = { item, added: true, parsed }
            }
        }
    })
}

async function add(bytes, name) {
    const { item, parsed, added } = await storeScore(bytes, name)
    load(item, parsed)
    return added
}

function dialog(title) {
    $('#panel h2').textContent = title
    $('#content').replaceChildren()
    if (!panel.open) panel.showModal()
    return $('#content')
}

function button(target, label, handler, cls = '') {
    const el = document.createElement('button')
    el.className = cls
    el.textContent = label
    el.onclick = handler
    target.appendChild(el)
    return el
}

function setting(target, label, values, selected, change, hint) {
    const field = document.createElement('div')
    field.className = 'field'
    const title = document.createElement('label')
    title.textContent = label
    if (hint) {
        const detail = document.createElement('small')
        detail.textContent = hint
        title.appendChild(detail)
    }
    field.appendChild(title)
    const group = document.createElement('div')
    group.className = 'switch'
    for (const [i, value] of values.entries()) {
        button(group, value, () => change(i), i === selected ? 'selected' : '')
    }
    field.appendChild(group)
    target.appendChild(field)
}

function settings() {
    const pane = dialog('练习设置')
    const version = window.Piano?.versionName?.()
    if (version) {
        const label = document.createElement('span')
        label.className = 'app-version'
        label.textContent = 'v' + version
        $('#panel h2').appendChild(label)
    }
    function set(key, value) {
        options[key] = value
        choices()
        refresh(true)
        settings()
    }
    setting(pane, '每页行数', [1, 2, 3, 4, 5], options.rows - 1, (i) => set('rows', i + 1))
    setting(pane, '每行小节', [2, 4, 6], options.columns / 2 - 1, (i) => set('columns', (i + 1) * 2))
    setting(
        pane,
        '收音灵敏度',
        ['低', '标准', '高'],
        sensitivities.indexOf(options.sensitivity),
        (i) => set('sensitivity', sensitivities[i]),
        '仅用于无差别继续',
    )
    setting(pane, '节奏检查', ['关', '开'], +options.rhythm, (i) => set('rhythm', !!i))
    setting(pane, '显示指法', ['关', '开'], +options.fingers, (i) => set('fingers', !!i))
    button(pane, '完成', () => panel.close(), 'primary')
}

function openFile() {
    libraryPage.close()
    $('#file').click()
}

$('#file').onchange = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    e.target.value = ''
    try {
        const extension = /\.(?:musicxml|xml)$/i
        if (!extension.test(file.name)) throw new Error('本地仅支持 .xml 或 .musicxml 格式的琴谱')
        if (file.size > 16000000) throw new Error('请选择小于 16 MB 的曲谱')
        const added = await add(await file.arrayBuffer(), file.name.replace(extension, ''))
        message(added ? '曲谱已导入' : '曲库已有这首曲谱，已打开')
    } catch (error) {
        message(error.message || '文件导入失败')
    }
}
$('.import').onclick = openFile
$('#empty-url').onclick = showUrlForm
$('#library').onclick = showLibrary
$('#library-file').onclick = openFile
$('#library-url').onclick = showUrlForm
$('#library-close').onclick = () => libraryPage.close()
scoreQuery.oninput = filterLibrary

function filterLibrary() {
    const query = scoreQuery.value.trim().toLowerCase()
    let visible = 0
    for (const row of scoreList.children) {
        row.hidden = !row.textContent.toLowerCase().includes(query)
        if (!row.hidden) visible++
    }
    const total = scoreList.childElementCount
    $('#score-count').textContent = query ? `${visible} / ${total} 首` : `${total} 首`
    const state = $('#library-state')
    state.hidden = visible > 0
    state.textContent = total ? '没有匹配的曲谱' : '从本地文件或链接导入第一份曲谱'
    scoreList.scrollTop = 0
}

function showLibrary() {
    stop()
    panel.close()
    scoreList.replaceChildren()
    scoreQuery.value = ''
    $('#score-count').textContent = ''
    $('#library-state').hidden = true
    libraryPage.showModal()

    // Keep only titles and IDs in the list, not every imported XML document.
    const entries = []
    const request = database.transaction('library').objectStore('library').index('displayTitle').openKeyCursor()
    request.onerror = () => {
        $('#library-state').textContent = '曲库读取失败，请重新打开'
        $('#library-state').hidden = false
    }
    request.onsuccess = () => {
        if (!libraryPage.open) return
        const cursor = request.result
        if (cursor) {
            entries.push({ id: cursor.primaryKey, title: cursor.key })
            cursor.continue()
            return
        }
        const collator = new Intl.Collator('zh-CN', { numeric: true })
        entries.sort((a, b) => collator.compare(a.title, b.title))
        const rows = document.createDocumentFragment()
        for (const { id, title } of entries) {
            const row = button(rows, title, async () => {
                const item = await readScore(id)
                if (!libraryPage.open || !row.isConnected) return
                load(item)
                libraryPage.close()
            }, 'score-entry')
            const current = id === record?.id
            row.setAttribute('aria-current', String(current))
            const glyph = document.createElement('i')
            icon(glyph, current ? 'wave' : 'music')
            row.prepend(glyph)
        }
        scoreList.replaceChildren(rows)
        filterLibrary()
    }
}

function showUrlForm() {
    libraryPage.close()
    const pane = dialog('链接导入')
    const form = $('#url-form').content.firstElementChild.cloneNode(true)
    pane.appendChild(form)
    const input = form.querySelector('input')
    const tabs = form.querySelectorAll('.switch button')
    const submit = form.querySelector('[type=submit]')
    const report = form.querySelector('.url-status')
    const hint = form.querySelector('.list-hint')
    const controller = new AbortController()
    const { signal } = controller
    panel.addEventListener('close', () => controller.abort(), { once: true, signal })
    let batch = false
    tabs.forEach((tab, index) => {
        tab.onclick = () => {
            batch = index === 1
            for (const option of tabs) {
                option.classList.toggle('selected', option === tab)
                option.setAttribute('aria-pressed', String(option === tab))
            }
            form.querySelector('label').textContent = batch ? 'JSON 清单链接' : 'MusicXML 链接'
            input.placeholder = batch ? 'https://example.com/list.json' : 'https://example.com/score.musicxml'
            hint.hidden = !batch
            report.hidden = true
            submit.textContent = batch ? '批量导入' : '导入曲谱'
        }
    })
    form.onsubmit = async (event) => {
        event.preventDefault()
        if (submit.disabled) return
        for (const el of form.elements) el.disabled = true
        report.hidden = false
        report.classList.remove('error')
        report.textContent = batch ? '正在读取清单…' : '正在下载曲谱…'
        const progress = (index, total, name) => {
            report.textContent = '正在导入 ' + index + ' / ' + total + ' · ' + name
        }
        try {
            const result = await importLinks(input.value, batch, signal, storeScore, progress)
            if (signal.aborted || !form.isConnected || !panel.open) return
            if (!batch) {
                load(result.first)
                panel.close()
                message(result.added ? '曲谱已导入' : '曲库已有这首曲谱，已打开')
                return
            }
            if (!score && result.first) load(result.first)
            controller.abort()
            const summary = dialog('批量导入完成')
            const counts = document.createElement('p')
            counts.textContent = `新增 ${result.added} 首 · 跳过重复 ${result.skipped} 项 · 失败 ${result.failures.length} 项`
            summary.appendChild(counts)
            const errors = document.createElement('div')
            errors.className = 'import-errors'
            for (const { position, reason } of result.failures) {
                const row = document.createElement('div')
                row.textContent = '第 ' + position + ' 项 · ' + reason
                errors.appendChild(row)
            }
            summary.appendChild(errors)
            button(summary, '查看曲库', showLibrary, 'primary')
        } catch (error) {
            if (signal.aborted) return
            report.textContent = error.message
            report.classList.add('error')
            for (const el of form.elements) el.disabled = false
        }
    }
}
$('#close').onclick = () => panel.close()
function closeOnBackdrop(e) {
    if (e.target === e.currentTarget) {
        const rect = e.currentTarget.getBoundingClientRect()
        if (
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom
        )
            e.currentTarget.close()
    }
}
panel.onclick = closeOnBackdrop
libraryPage.onclick = closeOnBackdrop
$('#settings').onclick = () => {
    stop()
    settings()
}
$('#mode').onclick = () => {
    stop()
    const pane = dialog('练习模式')
    for (const [mode, [title, detail]] of Object.entries(modes)) {
        const el = button(
            pane,
            '',
            () => {
                options.mode = mode
                if (score) {
                    if (mode === 'auto' && !tracker.index) seek(0)
                    else seek(currentMeasure(), tracker.current?.beat)
                } else choices()
                panel.close()
            },
            'choice' + (options.mode === mode ? ' selected' : ''),
        )
        const block = document.createElement('div')
        block.textContent = title
        const description = document.createElement('small')
        description.textContent = detail
        block.appendChild(description)
        el.appendChild(block)
        if (options.mode === mode) icon(el.appendChild(document.createElement('i')), mode === 'auto' ? 'play' : 'wave')
    }
}
$('#notation').onclick = (e) => {
    if (!e.target.dataset.value) return
    options.notation = e.target.dataset.value
    choices()
    refresh(true)
}
$('#hands').onclick = (e) => {
    if (!e.target.dataset.value || !score) return
    options.hand = +e.target.dataset.value
    seek(currentMeasure())
}
$('#fingers').onclick = () => {
    options.fingers = !options.fingers
    choices()
    refresh(true)
}
sheet.onclick = (e) => {
    const target = e.target.closest('[data-note],[data-measure]')
    if (!target) return
    const note = score.byId.get(target.dataset.note)
    if (note) seek(note.measure, note.beat)
    else seek(+target.dataset.measure)
}

$('#progress').oninput = (e) => {
    stop()
    $('#position').textContent = '第 ' + e.target.value + ' 小节'
}
$('#progress').onchange = (e) => seek(+e.target.value - 1)
function page(step) {
    if (!score || $(step < 0 ? '#prev' : '#next').disabled) return
    const width = options.rows * options.columns
    const index = (Math.floor(currentMeasure() / width) + step) * width
    seek(Math.max(0, Math.min(score.measures.length - 1, index)))
}
$('#prev').onclick = () => page(-1)
$('#next').onclick = () => page(1)
let touch
sheet.ontouchstart = (e) => {
    touch = e.touches[0]
}
sheet.ontouchend = (e) => {
    if (!touch) return
    const dx = e.changedTouches[0].clientX - touch.clientX
    const dy = e.changedTouches[0].clientY - touch.clientY
    if (Math.abs(dx) > 65 && Math.abs(dx) > 2 * Math.abs(dy)) page(dx < 0 ? 1 : -1)
    touch = null
}

const feedback = {
    advanced: '正在跟谱',
    correct: '正确',
    wrong: '错音',
    missing: '漏音',
    uncertain: '待确认',
    rhythm: '节奏偏差',
    extra: '多弹了音',
}
function flush(at) {
    micTimer = null
    if (!listening || !tracker.current) return
    const keys = [...attacks]
    const result = tracker.hear(keys, at, options, [...soft])
    attacks.clear()
    soft.clear()
    const played = options.mode === 'advance' ? '无差别继续' : keys.map(pitchName).join(' ')
    const expected = result.notes.map((n) => pitchName(n.midi)).join(' ')
    const detail = expected ? played + ' · 应弹 ' + expected : played
    $('#status').className = result.kind
    status(feedback[result.kind], detail)
    refresh()
    if (!tracker.current) {
        stop()
        status('练习完成', '点击可重新开始')
    }
}

window.hear = (keys, at, weak = []) => {
    if (!listening || !keys.length) return
    keys.forEach((k) => attacks.add(k))
    weak.forEach((k) => soft.add(k))
    if (!micTimer) {
        // Low strings take longer to resolve than treble notes of the same chord.
        const event = tracker.current
        const next = tracker.events[tracker.index + 1]
        const span = event?.notes.length > 1 ? 150 : 98
        const estimated = tracker.interval && next ? tracker.interval * (next.time - event.time) : Infinity
        const wait = Math.max(45, Math.min(span, estimated * 0.7))
        micTimer = setTimeout(() => flush(at), wait)
    }
}
window.level = (value) => {
    $('.status i').style.boxShadow = '0 0 0 ' + Math.min(8, value / 10) + 'px #80cdbb44'
}
window.micState = (state) => {
    if (options.mode === 'auto') {
        if (state === 'on') window.Piano?.stop()
        return
    }
    listening = state === 'on'
    $('#status').className = ''
    icon($('#listen i'), listening ? 'pause' : 'mic')
    $('#listen span').textContent = listening ? '暂停练习' : '开始练习'
    if (listening && options.mode === 'advance') status('正在聆听', '识别到琴键后前进')
    else if (listening) status('正在聆听', options.rhythm ? '音准与节奏' : '音准检查')
    else {
        clearTimeout(micTimer)
        micTimer = null
        attacks.clear()
        soft.clear()
        window.level(0)
        if (tracker) tracker.last = null
        status('已暂停', '点击开始继续')
        if (state === 'denied') message('请允许使用麦克风，才能识别弹奏')
        if (state === 'error') message('麦克风不可用，请稍后重试')
    }
}
function updatePlayback() {
    refresh()
    if (!tracker.current) {
        window.Piano?.keepScreenOn(false)
        playbackControls()
        status('播放完成', '已到曲尾')
    }
}

function pausePlayback() {
    if (!(tracker instanceof Playback) || !tracker.running) return
    tracker.pause()
    window.Piano?.keepScreenOn(false)
    playbackControls()
    status('已暂停', '点击继续播放')
}
window.pausePlayback = pausePlayback
document.addEventListener('visibilitychange', () => {
    if (document.hidden) pausePlayback()
})

function stop() {
    pausePlayback()
    if (listening) {
        window.Piano?.stop()
        window.micState('off')
    }
}
$('#listen').onclick = () => {
    if (listening || tracker.running) return stop()
    if (!tracker.current) seek(0)
    if (options.mode === 'auto') {
        tracker.start()
        window.Piano?.keepScreenOn(true)
        playbackControls()
        status('播放中', '四分音符为一拍')
        return
    }
    if (!window.Piano) return message('请在 Android 应用中使用麦克风练习')
    window.Piano.start(options.mode === 'advance' ? options.sensitivity : 'GRADED')
}
window.backAction = () => {
    if (panel.open) panel.close()
    else if (libraryPage.open) libraryPage.close()
    else if (listening || tracker?.running) stop()
    else return false
    return true
}

async function init() {
    choices()
    $('#prev').disabled = $('#next').disabled = true
    database = await openDB()
    const last = localStorage.getItem('last')
    const item = last && (await readScore(last))
    if (item) return load(item)
    const demo = await fetch('private.musicxml')
    if (demo.ok) return add(await demo.arrayBuffer(), '练习曲')
    throw new Error('empty')
}
let resizeTimer
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => refresh(true), 120)
})
init().catch((error) => {
    if (error.message !== 'empty') message(error.message)
    sheet.hidden = $('#timeline').hidden = true
    $('#empty').hidden = false
})
