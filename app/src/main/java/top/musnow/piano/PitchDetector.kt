package top.musnow.piano

import kotlin.math.*

enum class PickupMode(val minimumPeak: Double) {
    GRADED(0.0012),
    LOW(0.0024),
    STANDARD(GRADED.minimumPeak),
    HIGH(0.0006)
}

/** Spectral peak and attack detector. A result contains newly struck MIDI keys only. */
class PitchDetector @JvmOverloads constructor(rate: Int, private val pickup: PickupMode = PickupMode.GRADED) {
    private val size = 8192
    private val window = size / 2
    private val binHz = rate / (2.0 * size)
    private val samples = DoubleArray(window)
    private val weights = DoubleArray(window) { 0.5 - 0.5 * cos(2 * PI * it / window) }
    private val re = DoubleArray(size)
    private val im = DoubleArray(size)
    private val cosine = DoubleArray(size / 2) { cos(2 * PI * it / size) }
    private val sine = DoubleArray(size / 2) { -sin(2 * PI * it / size) }
    private val magnitude = DoubleArray(size / 2)
    private val previous = DoubleArray(109)
    private val envelope = DoubleArray(109)
    private val recentPeak = DoubleArray(109)
    private val stable = IntArray(109)
    private val candidate = BooleanArray(109)
    private var peakLevel = 0.0
    private val lastAttack = IntArray(109) { -rate }
    private val refractory = rate / 9
    private var clock = 0
    var level = 0
        private set
    val weak = mutableListOf<Int>()

    fun process(input: ShortArray, length: Int): List<Int> {
        val step = length / 2
        samples.copyInto(samples, 0, step)
        var power = 0.0
        for (i in 0 until step) {
            val value = (input[2 * i] + input[2 * i + 1]) / 65536.0
            samples[window - step + i] = value
            power += value * value
        }
        clock += length
        level = (sqrt(power / max(1, step)) * 1200).toInt().coerceAtMost(100)
        spectrum()
        val peaks = DoubleArray(109)
        val freqs = DoubleArray(109)
        var loudest = 0.0
        for (i in 9..(4400 / binHz).toInt()) {
            val value = magnitude[i]
            if (value < 0.00045 || value < magnitude[i - 1] || value <= magnitude[i + 1]) continue
            val left = magnitude[i - 1]
            val right = magnitude[i + 1]
            val offset = (right - left) / (2 * (2 * value - left - right))
            val hz = (i + offset) * binHz
            val pitch = 69 + 12 * log2(hz / 440)
            val key = pitch.roundToInt()
            if (key !in 21..108 || abs(pitch - key) > 0.47 || value <= peaks[key]) continue
            peaks[key] = value
            freqs[key] = hz
            loudest = max(loudest, value)
        }

        val attacks = mutableListOf<Int>()
        peakLevel = max(loudest, peakLevel * 0.84)
        weak.clear()
        val roots = mutableListOf<Int>()
        for (key in 21..108) {
            val strength = peaks[key]
            recentPeak[key] = max(strength, recentPeak[key] * 0.94)
            val rising = strength > previous[key] * 1.12 && strength > envelope[key] * 1.12
            previous[key] = strength
            envelope[key] = max(strength, envelope[key] * 0.80)
            if (strength < max(pickup.minimumPeak, peakLevel * 0.12)) {
                if (rising && strength > max(0.0006, loudest * 0.025)) weak.add(key)
                stable[key] = 0
                candidate[key] = false
                continue
            }
            val overtone = roots.any { lower ->
                val ratio = freqs[key] / freqs[lower]
                val harmonic = ratio.roundToInt()
                val detuning = abs(freqs[key] / harmonic - freqs[lower])
                harmonic in 2..12 && detuning < max(5.5, freqs[lower] * 0.018) &&
                    strength < peaks[lower] * (if (harmonic == 2) 0.70 else 0.50)
            }
            if (overtone) {
                weak.add(key)
                stable[key] = 0
                candidate[key] = false
                continue
            }
            roots.add(key)
            stable[key]++
            if (rising && clock - lastAttack[key] >= refractory) candidate[key] = true
            val frames = 4
            val threshold = max(envelope[key] * 0.95, recentPeak[key] * 0.75)
            if (candidate[key] && stable[key] >= frames && strength >= threshold) {
                if (pickup != PickupMode.GRADED && !isTonalPeak(key, freqs[key])) continue
                attacks.add(key)
                lastAttack[key] = clock
                candidate[key] = false
            }
        }
        return attacks.sortedByDescending { peaks[it] }.take(10)
    }

    // A piano tone should be near a key frequency and at least six times the
    // median magnitude of nearby bins. This check is independent of the score.
    private fun isTonalPeak(key: Int, hz: Double): Boolean {
        if (abs(69 + 12 * log2(hz / 440) - key) > 0.25) return false
        val bin = (hz / binHz).roundToInt()
        val start = max(1, bin - 32)
        val end = min(magnitude.lastIndex, bin + 32)
        val floor = magnitude[bin] / 6
        var quiet = 0
        for (i in start..end) {
            if (magnitude[i] < floor) quiet++
        }
        return quiet * 2 > end - start + 1
    }

    private fun spectrum() {
        im.fill(0.0)
        re.fill(0.0)
        val shift = 32 - Integer.numberOfTrailingZeros(size)
        for (i in samples.indices) {
            re[Integer.reverse(i) ushr shift] = samples[i] * weights[i]
        }
        var half = 1
        while (half < size) {
            val stride = size / (2 * half)
            for (base in 0 until size step half * 2) {
                for (j in 0 until half) {
                    val a = base + j
                    val b = a + half
                    val c = cosine[j * stride]
                    val s = sine[j * stride]
                    val real = c * re[b] - s * im[b]
                    val imaginary = s * re[b] + c * im[b]
                    re[b] = re[a] - real
                    im[b] = im[a] - imaginary
                    re[a] += real
                    im[a] += imaginary
                }
            }
            half *= 2
        }
        for (i in 0..(4400 / binHz).toInt() + 1) {
            magnitude[i] = sqrt(re[i] * re[i] + im[i] * im[i]) * 4 / window
        }
    }
}
