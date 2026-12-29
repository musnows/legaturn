package top.musnow.piano

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Process
import android.os.SystemClock

class PianoRecorder(
    private val pickup: PickupMode,
    private val emit: (PianoRecorder, String) -> Unit
) : Thread("Piano input") {
    @Volatile private var active = true

    fun cancel() {
        active = false
    }

    @SuppressLint("MissingPermission")
    override fun run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
        val rate = 44100
        val buffer = ShortArray(1024)
        val channel = AudioFormat.CHANNEL_IN_MONO
        val encoding = AudioFormat.ENCODING_PCM_16BIT
        var recorder: AudioRecord? = null
        try {
            val size = AudioRecord.getMinBufferSize(rate, channel, encoding)
            recorder = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,
                rate, channel, encoding, maxOf(size * 2, buffer.size * 8))
            val detector = PitchDetector(rate, pickup)
            recorder.startRecording()
            check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            emit(this, "micState('on')")
            var count = 0
            while (active) {
                val read = recorder.read(buffer, 0, buffer.size)
                check(read > 0)
                val notes = detector.process(buffer, read)
                if (notes.isNotEmpty()) {
                    emit(this, "hear([${notes.joinToString()}],${SystemClock.elapsedRealtime()},[${detector.weak.joinToString()}])")
                }
                if (++count % 5 == 0) emit(this, "level(${detector.level})")
            }
        } catch (_: RuntimeException) {
            emit(this, "micState('error')")
        } finally {
            recorder?.release()
        }
    }
}
