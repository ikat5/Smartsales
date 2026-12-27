package com.salesgate.sr

import java.io.File
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PointsTest {
    private val file = File.createTempFile("points", null).apply { delete() }
    private fun pt(n: Int) = Point(n * 1000L, 24.9, 91.87, 8f)

    @Test fun `points survive a restart and leave in order`() {
        Points(file).apply { add(pt(1)); add(pt(2)); add(pt(3)) }
        val again = Points(file)
        assertEquals(listOf(pt(1), pt(2)), again.first(2))
        again.drop(2)
        again.add(pt(4))
        assertEquals(listOf(pt(3), pt(4)), Points(file).first(10))
        again.drop(99)
        assertEquals(0, Points(file).size)
    }

    @Test fun `a broken last line is skipped`() {
        file.writeText(pt(1).line() + "\n2000 24.9")
        assertEquals(listOf(pt(1)), Points(file).first(10))
    }

    @Test fun `json has dots and utc time whatever the phone language`() {
        Locale.setDefault(Locale.forLanguageTag("bn-BD-u-nu-beng"))
        assertEquals("""{"ts":"1970-01-01T00:00:01Z","lat":24.900000,"lon":91.870000,"accuracy":8.0}""", pt(1).json())
    }

    @Test fun `speed and direction are kept when the phone knows them, and points of version 1_2 still load`() {
        val p = Point(1000, 24.9, 91.87, 8f, 1.44f, 271.6f)
        file.writeText("500 24.9 91.87 8.0\n" + p.line() + "\n")
        assertEquals(listOf(Point(500, 24.9, 91.87, 8f), p), Points(file).first(10))
        assertEquals("""{"ts":"1970-01-01T00:00:01Z","lat":24.900000,"lon":91.870000,"accuracy":8.0,"speed":1.4,"heading":272}""", p.json())
    }

    @Test fun `keeps moves and the regular sign of life, not jitter or rough positions`() {
        assertTrue(keep(10f, null, 0, 60_000))
        assertTrue(keep(10f, 20f, 15_000, 60_000))
        assertFalse(keep(10f, 19f, 15_000, 60_000))
        assertFalse(keep(50f, 40f, 15_000, 60_000)) // the move is smaller than the error
        assertTrue(keep(10f, 0f, 60_000, 60_000))
        assertFalse(keep(101f, null, 60_000, 60_000))
    }
}
