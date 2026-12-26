package expo.modules.fsremind

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Test

class RingsTest {
  private val taipei = TimeZone.getTimeZone("Asia/Taipei")
  private val berlin = TimeZone.getTimeZone("Europe/Berlin")
  private fun ring(at: String, title: String = "合約到期：租賃契約書", url: String = "/document/a") = Ring(at, title, "到期日 2027年1月31日（還有 7 天）", "到期日 2027年1月31日", url)
  private fun at(text: String, zone: TimeZone = taipei) = ring(text).millis(zone)

  @Test
  fun `rings at nine wherever the phone is`() {
    assertEquals(1_798_678_800_000 - 8 * 3_600_000L, at("2026-12-31T01:00"))
    assertEquals(7 * 3_600_000L, at("2027-01-24T09:00", berlin) - at("2027-01-24T09:00"))
    // Half past two does not exist on that night: the clock goes from two to three.
    assertEquals(at("2027-03-28T03:30", berlin), at("2027-03-28T02:30", berlin))
    assertEquals(Long.MAX_VALUE, at("soon"))
  }

  @Test
  fun `says what is due and keeps the rest, the next one first`() {
    val rings = listOf(ring("2027-02-01T09:00"), ring("2027-01-24T09:00"), ring("2027-01-31T09:00"))
    val d = due(rings, at("2027-01-24T09:00"), taipei)
    assertEquals(listOf("2027-01-24T09:00"), d.now.map { it.at })
    assertEquals(listOf("2027-01-31T09:00", "2027-02-01T09:00"), d.later.map { it.at })
    assertEquals(0, due(rings, at("2027-01-24T08:59"), taipei).now.size)
  }

  @Test
  fun `speaks once of each paper after the phone was off, and not of in seven days`() {
    val rings = listOf(ring("2027-01-24T09:00"), ring("2027-01-30T09:00"), ring("2027-01-30T09:00", "交報告"), ring("2027-01-29T09:00", url = "/document/b"))
    val d = due(rings, at("2027-02-02T20:00"), taipei)
    assertEquals(listOf("2027-01-30T09:00 /document/a", "2027-01-30T09:00 /document/a", "2027-01-29T09:00 /document/b"), d.now.sortedBy { it.url }.map { "${it.at} ${it.url}" })
    assertEquals("到期日 2027年1月31日", d.now[0].wordsAt(at("2027-02-02T20:00"), taipei))
    assertEquals("到期日 2027年1月31日（還有 7 天）", rings[0].wordsAt(at("2027-01-24T21:00"), taipei))
  }

  @Test
  fun `comes back out of the file as it went in`() {
    val rings = listOf(ring("2027-01-24T09:00"), Ring("2027-01-25T09:00", "🔔 \"Rent\"\n2", "", "", "/tools/mistakes?review=1"))
    val file = ByteArrayOutputStream().also { write(rings, it) }.toByteArray()
    assertEquals(rings, read(ByteArrayInputStream(file)))
  }
}
