function scoreUrl(value) {
    if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return null
    try {
        const url = new URL(value.trim())
        if (url.username || url.password) return null
        url.hash = ''
        return url.href
    } catch {
        return null
    }
}

function fileName(link) {
    const path = new URL(link).pathname
    const name = path.split('/').pop().replace(/\.(musicxml|xml)$/i, '') || '未命名曲谱'
    try {
        return decodeURIComponent(name)
    } catch {
        return name
    }
}

async function download(url, signal) {
    let response
    try {
        response = await fetch('score-download', {
            headers: { 'X-Score-URL': url },
            signal,
            cache: 'no-store',
        })
    } catch {
        throw new Error('下载失败，请检查网络连接')
    }
    if (response.status === 413) throw new Error('文件超过 16 MB')
    if (response.status === 504) throw new Error('下载超时')
    if (!response.ok) throw new Error('下载失败（HTTP ' + response.status + '）')
    return response.arrayBuffer()
}

function parseList(text) {
    let entries
    try {
        entries = JSON.parse(text)
    } catch {
        throw new Error('无法解析 JSON，请检查清单链接')
    }
    if (!Array.isArray(entries)) throw new Error('JSON 顶层应为链接数组')
    if (!entries.length) throw new Error('清单中没有曲谱链接')
    return entries
}

export async function importLinks(input, batch, signal, save, progress) {
    const source = scoreUrl(input)
    if (!source) throw new Error('请输入有效的 HTTP 或 HTTPS 链接')
    const entries = batch ? parseList(new TextDecoder().decode(await download(source, signal))) : [source]
    const links = new Map()
    const result = { added: 0, skipped: 0, failures: [], first: null }
    entries.forEach((entry, i) => {
        const link = scoreUrl(entry)
        if (!link) result.failures.push({ position: i + 1, reason: '无效的曲谱链接' })
        else if (links.has(link)) result.skipped++
        else links.set(link, i + 1)
    })

    let current = 0
    for (const [link, position] of links) {
        if (signal.aborted) break
        const name = fileName(link)
        progress(++current, links.size, name)
        try {
            const bytes = await download(link, signal)
            if (signal.aborted) break
            const { item, added } = await save(bytes, name, signal)
            if (added) result.added++
            else result.skipped++
            result.first ??= item
        } catch (error) {
            if (signal.aborted) break
            if (!batch) throw error
            result.failures.push({ position, reason: name + ' · ' + error.message })
        }
    }
    result.failures.sort((a, b) => a.position - b.position)
    return result
}
