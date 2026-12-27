package com.salesgate.sr

import java.io.File
import java.time.Instant
import java.util.Locale

/** One position, with its time on the server's clock (epoch milliseconds). */
data class Point(val ts: Long, val lat: Double, val lon: Double, val accuracy: Float, val speed: Float? = null, val heading: Float? = null) {
    fun line() = "$ts $lat $lon $accuracy ${speed ?: "-"} ${heading ?: "-"}"
    fun json() = String.format(Locale.ROOT, """{"ts":"%s","lat":%.6f,"lon":%.6f,"accuracy":%.1f""", Instant.ofEpochMilli(ts), lat, lon, accuracy) +
        (speed?.let { String.format(Locale.ROOT, ""","speed":%.1f""", it.coerceIn(0f, 150f)) } ?: "") + (heading?.let { String.format(Locale.ROOT, ""","heading":%.0f""", it.coerceIn(0f, 360f)) } ?: "") + "}"

    companion object {
        /** A line cut off by a dead battery is skipped, not fatal. Version 1.2 and older wrote only the first four values. */
        fun parse(line: String): Point? {
            val p = line.split(" ")
            return if (p.size != 4 && p.size != 6) null else Point(
                p[0].toLongOrNull() ?: return null, p[1].toDoubleOrNull() ?: return null,
                p[2].toDoubleOrNull() ?: return null, p[3].toFloatOrNull() ?: return null,
                p.getOrNull(4)?.toFloatOrNull(), p.getOrNull(5)?.toFloatOrNull())
        }
    }
}

/** Points not yet accepted by the server, oldest first, in a file: they survive no signal, a killed app and a restart. */
class Points(private val file: File) {
    private val all = if (file.exists()) file.readLines().mapNotNull(Point::parse).toMutableList() else mutableListOf()

    val size: Int @Synchronized get() = all.size

    @Synchronized fun add(p: Point) {
        file.appendText(p.line() + "\n")
        all.add(p)
    }

    @Synchronized fun first(n: Int) = all.take(n)

    @Synchronized fun drop(n: Int) {
        repeat(minOf(n, all.size)) { all.removeAt(0) }
        val tmp = File(file.path + ".tmp") // a crash while writing must not lose the list
        tmp.writeText(all.joinToString("") { it.line() + "\n" })
        tmp.renameTo(file)
    }

    @Synchronized fun clear() = drop(all.size)
}

const val MAX_ERROR_M = 100f // a rougher position would draw a false way
const val MIN_MOVE_M = 20f

/** Keep a position when the salesman moved, or when the usual interval passed without a move (it shows that they are there). */
fun keep(accuracy: Float, movedM: Float?, sinceMs: Long, intervalMs: Long) =
    accuracy <= MAX_ERROR_M && (movedM == null || movedM >= maxOf(MIN_MOVE_M, accuracy) || sinceMs >= intervalMs)
