package expo.modules.fsremind

import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** One reminder. `at`: the clock on the wall, "2026-12-30T09:00", wherever the phone is by then. */
internal data class Ring(
  val at: String,
  val title: String,
  val body: String,
  /** The body for any other day than `at`: "in 7 days" is only true on that one. */
  val late: String,
  /** The screen of the app that opens. */
  val url: String,
) {
  /** Nine o'clock here. A time that the clock skips in spring is the one an hour later; what is no time at all never comes. */
  fun millis(zone: TimeZone): Long = SimpleDateFormat("yyyy-MM-dd'T'HH:mm", Locale.ROOT).apply { timeZone = zone }.parse(at, ParsePosition(0))?.time ?: Long.MAX_VALUE

  fun wordsAt(now: Long, zone: TimeZone): String =
    if (SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).apply { timeZone = zone }.format(now) == at.take(10)) body else late
}

/** What to say now, and what is still to come. */
internal class Due(val now: List<Ring>, val later: List<Ring>)

/**
 * A phone that was off for a week has missed several: a contract that ends says so once then, with the last of its reminders.
 */
internal fun due(rings: List<Ring>, now: Long, zone: TimeZone): Due {
  val (come, later) = rings.sortedBy { it.millis(zone) }.partition { it.millis(zone) <= now }
  return Due(come.associateBy { it.url to it.title }.values.toList(), later)
}

/** As a file: nothing but text, each with its length. */
internal fun write(rings: List<Ring>, to: OutputStream) {
  val out = DataOutputStream(to)
  out.writeInt(rings.size)
  for (r in rings) for (text in listOf(r.at, r.title, r.body, r.late, r.url)) out.writeUTF(text)
  out.flush()
}

internal fun read(from: InputStream): List<Ring> {
  val s = DataInputStream(from)
  return List(s.readInt()) { Ring(s.readUTF(), s.readUTF(), s.readUTF(), s.readUTF(), s.readUTF()) }
}
