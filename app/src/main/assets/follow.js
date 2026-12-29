// The transport advances on attacks, never on a timer. A silent pause holds the cursor.
export class Follower {
    constructor(events, index = 0) {
        this.events = events
        this.index = index
        this.marks = new Map()
        this.matched = new Set()
        this.interval = null
        this.last = null
        this.pending = null
    }

    get current() {
        return this.events[this.index]
    }

    hear(keys, at, settings, weak = []) {
        if (!this.current || !keys.length) return
        if (settings.mode === 'advance') {
            const offBeat = this.checkRhythm(at, this.current.time)
            this.index++
            return { kind: settings.rhythm && offBeat ? 'rhythm' : 'advanced', notes: [] }
        }
        const strict = settings.mode ? settings.mode === 'strict' : settings.strict
        const heard = new Set(keys)
        const matches = (event) => event?.notes.some((note) => heard.has(note.midi))
        if (!strict && !matches(this.current)) {
            // Require two consecutive matching attacks before jumping over missed notes.
            const next = this.pending?.indices.find((i) => matches(this.events[i + 1]))
            if (next !== undefined) {
                while (this.index < next) this.markMissing()
                this.markEvent(this.pending.keys, [], false)
                this.index++
                this.last = null
            } else {
                const possible = []
                for (let i = this.index + 1; i <= this.index + 5; i++) {
                    if (matches(this.events[i])) possible.push(i)
                }
                this.pending = { indices: possible, keys: heard }
                this.markEvent(heard, [], true)
                return { kind: 'wrong', notes: this.current.notes }
            }
        }
        this.pending = null
        const event = this.current
        const details = this.markEvent(heard, weak, !matches(event))
        if (strict && details.missing.length) {
            return { kind: matches(event) ? 'missing' : 'wrong', notes: details.missing }
        }
        if (strict && details.extra) {
            this.matched.clear()
            return { kind: 'extra', notes: event.notes }
        }
        const offBeat = this.checkRhythm(at, event.time)
        this.index++
        this.matched.clear()
        if (details.missing.length) return { kind: 'missing', notes: details.missing }
        if (details.extra) return { kind: 'extra', notes: [] }
        if (details.uncertain) return { kind: 'uncertain', notes: [] }
        return { kind: settings.rhythm && offBeat ? 'rhythm' : 'correct', notes: [] }
    }

    markMissing() {
        for (const n of this.current.notes) {
            if (this.marks.get(n.id) !== 'wrong') this.marks.set(n.id, 'missed')
        }
        this.index++
    }

    markEvent(heard, weak, wrong) {
        const missing = []
        let uncertain = false
        const extra = [...heard].some((key) => !this.current.notes.some((n) => n.midi === key))
        for (const n of this.current.notes) {
            if (heard.has(n.midi)) this.matched.add(n.midi)
            if (this.matched.has(n.midi)) this.marks.set(n.id, 'correct')
            else if (!wrong && weak.includes(n.midi)) {
                this.marks.set(n.id, 'uncertain')
                uncertain = true
            } else {
                missing.push(n)
                this.marks.set(n.id, wrong ? 'wrong' : 'missed')
            }
        }
        return { missing, extra, uncertain }
    }

    checkRhythm(at, beat) {
        let off = false
        if (this.last) {
            const elapsed = at - this.last.at
            const distance = beat - this.last.beat
            const speed = elapsed / distance
            if (elapsed < 3000 && speed > 150 && speed < 2500) {
                off = this.interval !== null && Math.abs(speed / this.interval - 1) > 0.32
                this.interval = this.interval === null ? speed : this.interval * 0.8 + speed * 0.2
            } else this.interval = null
        }
        this.last = { at, beat }
        return off
    }
}

// Rotate the consumed slots while keeping the active staff in place.
export function slots(measure, rows, columns) {
    const size = rows === 1 ? columns / 2 : columns
    const count = Math.max(2, rows)
    const current = Math.floor(measure / size)
    return Array.from({ length: count }, (_, slot) => {
        const ahead = (slot - (current % count) + count) % count
        return (current + ahead) * size
    })
}
