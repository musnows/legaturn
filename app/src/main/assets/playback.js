// Traditional Mälzel scale. Each slider step moves one mark on the pendulum.
export const tempos = [
    40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60,
    63, 66, 69, 72,
    76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120,
    126, 132, 138, 144,
    152, 160, 168, 176, 184, 192, 200, 208,
]

export function parseTempo(value) {
    const text = String(value).trim()
    const bpm = Number(text)
    return /^\d+$/.test(text) && bpm >= 10 && bpm <= 300 ? bpm : null
}

export function nearestMark(bpm) {
    return tempos.reduce((best, value, i) => {
        return Math.abs(value - bpm) < Math.abs(tempos[best] - bpm) ? i : best
    }, 0)
}

// MusicXML durations have already been converted to quarter notes. Include rests,
// tied continuations and empty bars so the cursor never skips their elapsed time.
export class Playback {
    constructor(score, hand, measure, beat, bpm, onUpdate) {
        this.events = []
        for (const bar of score.measures) {
            const offsets = new Set([0])
            for (const note of bar.notes) {
                if (!hand || note.hand === hand) offsets.add(note.beat)
            }
            for (const offset of [...offsets].sort((a, b) => a - b)) {
                this.events.push({ measure: bar.index, beat: offset, time: bar.start + offset })
            }
        }
        const last = score.measures.at(-1)
        this.end = last.start + last.length
        this.position = score.measures[measure].start + beat
        this.index = this.events.findLastIndex((event) => event.time <= this.position)
        this.marks = new Map()
        this.bpm = bpm
        this.onUpdate = onUpdate
        this.timer = null
    }

    get current() {
        return this.events[this.index]
    }

    get running() {
        return this.timer !== null
    }

    get nextTime() {
        return this.events[this.index + 1]?.time ?? this.end
    }

    start() {
        if (this.running || !this.current) return
        this.anchor = performance.now()
        this.schedule()
    }

    pause() {
        if (!this.running) return
        clearTimeout(this.timer)
        this.timer = null
        this.position = this.timeAt(performance.now())
    }

    setTempo(bpm) {
        const resume = this.running
        this.pause()
        this.bpm = bpm
        if (resume) this.start()
    }

    timeAt(now) {
        return this.position + ((now - this.anchor) * this.bpm) / 60000
    }

    schedule() {
        // Always use the original time anchor, including after a slow score redraw.
        const due = this.anchor + ((this.nextTime - this.position) * 60000) / this.bpm
        this.timer = setTimeout(() => {
            const time = this.timeAt(performance.now())
            const previous = this.index
            while (this.current && time >= this.nextTime) this.index++
            if (this.current) this.schedule()
            else this.timer = null
            if (previous !== this.index) this.onUpdate()
        }, Math.max(1, Math.ceil(due - performance.now())))
    }
}
