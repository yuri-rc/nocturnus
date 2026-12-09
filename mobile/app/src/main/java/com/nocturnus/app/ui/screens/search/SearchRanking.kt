package com.nocturnus.app.ui.screens.search

import com.nocturnus.app.data.model.SearchItem
import java.text.Normalizer
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

enum class SearchSectionKey(val wireKey: String) {
    ARTISTS("artists"),
    ALBUMS("albums"),
    TRACKS("tracks");

    companion object {
        val DEFAULT_ORDER = listOf(ARTISTS, ALBUMS, TRACKS)

        fun fromWire(value: String?): SearchSectionKey? = when (value?.lowercase()) {
            "artists" -> ARTISTS
            "albums" -> ALBUMS
            "tracks" -> TRACKS
            else -> null
        }

        fun normalizeOrder(raw: List<String>?): List<SearchSectionKey> {
            if (raw.isNullOrEmpty()) return DEFAULT_ORDER
            val parsed = raw.mapNotNull { fromWire(it) }.distinct().toMutableList()
            if (parsed.isEmpty()) return DEFAULT_ORDER
            for (k in DEFAULT_ORDER) {
                if (k !in parsed) parsed.add(k)
            }
            return parsed
        }
    }
}

object SearchRanking {
    private val DIACRITICS_REGEX = Regex("\\p{InCombiningDiacriticalMarks}+")
    private val NON_ALNUM_REGEX = Regex("[^\\p{L}\\p{N}\\s]+")
    private val MULTI_SPACE_REGEX = Regex("\\s+")

    fun normalizeSearchText(value: String?): String {
        if (value.isNullOrBlank()) return ""
        val lower = value.lowercase()
        val nfd = Normalizer.normalize(lower, Normalizer.Form.NFD)
        val noAccents = DIACRITICS_REGEX.replace(nfd, "")
        val noPunct = NON_ALNUM_REGEX.replace(noAccents, " ")
        return MULTI_SPACE_REGEX.replace(noPunct, " ").trim()
    }

    private fun tokenize(normalized: String): List<String> =
        if (normalized.isEmpty()) emptyList() else normalized.split(" ").filter { it.isNotEmpty() }

    private fun levenshtein(a: String, b: String): Int {
        if (a == b) return 0
        if (a.isEmpty()) return b.length
        if (b.isEmpty()) return a.length

        var prev = IntArray(b.length + 1) { it }
        var curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            val ca = a[i - 1]
            for (j in 1..b.length) {
                val cost = if (ca == b[j - 1]) 0 else 1
                curr[j] = minOf(
                    prev[j] + 1,
                    curr[j - 1] + 1,
                    prev[j - 1] + cost,
                )
            }
            val tmp = prev
            prev = curr
            curr = tmp
        }
        return prev[b.length]
    }

    private fun fuzzyTokenScore(queryNorm: String, targetNorm: String): Int {
        val qTokens = tokenize(queryNorm)
        val tTokens = tokenize(targetNorm)
        if (qTokens.isEmpty() || tTokens.isEmpty()) return 0

        var matchedWeight = 0.0
        for (qt in qTokens) {
            var bestTokenSim = 0.0
            for (tt in tTokens) {
                if (tt == qt) {
                    bestTokenSim = 1.0
                    break
                }
                if (tt.startsWith(qt) || qt.startsWith(tt)) {
                    val ratio = min(qt.length, tt.length).toDouble() / max(qt.length, tt.length).toDouble()
                    bestTokenSim = max(bestTokenSim, 0.85 * ratio)
                    continue
                }
                val maxLen = max(qt.length, tt.length)
                if (maxLen < 3) continue
                val dist = levenshtein(qt, tt)
                val maxAllowed = if (maxLen <= 4) 1 else 2
                if (dist <= maxAllowed) {
                    val sim = 1.0 - dist.toDouble() / maxLen.toDouble()
                    bestTokenSim = max(bestTokenSim, sim)
                }
            }
            matchedWeight += bestTokenSim
        }

        val avgSim = matchedWeight / qTokens.size.toDouble()
        if (avgSim < 0.45) return 0

        val wholeMax = max(queryNorm.length, targetNorm.length)
        val wholeDist = if (wholeMax <= 40) levenshtein(queryNorm, targetNorm) else wholeMax
        val wholeSim = if (wholeMax > 0) max(0.0, 1.0 - wholeDist.toDouble() / wholeMax.toDouble()) else 0.0
        val combined = max(avgSim, wholeSim)
        return min(44, max(22, (22.0 + (combined - 0.45) * 40.0).roundToInt()))
    }

    fun scoreSearchMatch(rawQuery: String?, rawTarget: String?): Int {
        val q = normalizeSearchText(rawQuery)
        val t = normalizeSearchText(rawTarget)
        if (q.isEmpty() || t.isEmpty()) return 0
        if (q == t) return 100

        val lengthRatio = min(q.length, t.length).toDouble() / max(q.length, t.length).toDouble()
        if (t.startsWith(q)) {
            return min(95, max(82, (82.0 + 13.0 * lengthRatio).roundToInt()))
        }

        val qTokens = tokenize(q)
        val tTokens = tokenize(t)
        if (qTokens.isNotEmpty() && tTokens.isNotEmpty()) {
            val allWordsPresent = qTokens.all { qt ->
                tTokens.any { tt -> tt == qt || tt.startsWith(qt) }
            }
            if (allWordsPresent) {
                val tokenCoverage = min(1.0, qTokens.size.toDouble() / tTokens.size.toDouble())
                return min(
                    79,
                    max(68, (68.0 + 11.0 * ((tokenCoverage + lengthRatio) / 2.0)).roundToInt()),
                )
            }
        }

        if (t.contains(q)) {
            return min(64, max(50, (50.0 + 14.0 * lengthRatio).roundToInt()))
        }

        return fuzzyTokenScore(q, t)
    }

    fun scoreIndirectMatch(rawQuery: String?, vararg indirectTargets: String?): Int {
        var best = 0
        for (target in indirectTargets) {
            val raw = scoreSearchMatch(rawQuery, target)
            if (raw > 0) {
                val capped = min(18, max(1, (raw * 0.18).roundToInt()))
                if (capped > best) best = capped
            }
        }
        return best
    }

    fun computeSectionOrder(
        artistsScore: Int,
        albumsScore: Int,
        tracksScore: Int,
    ): List<SearchSectionKey> {
        data class Entry(val key: SearchSectionKey, val score: Int, val defaultIdx: Int)

        val entries = mutableListOf(
            Entry(SearchSectionKey.ARTISTS, artistsScore, 0),
            Entry(SearchSectionKey.ALBUMS, albumsScore, 1),
            Entry(SearchSectionKey.TRACKS, tracksScore, 2),
        )
        if (entries.all { it.score == 0 }) return SearchSectionKey.DEFAULT_ORDER

        entries.sortWith(compareByDescending<Entry> { it.score }.thenBy { it.defaultIdx })

        for (pass in entries.indices) {
            for (i in 0 until entries.size - 1) {
                val curr = entries[i]
                val next = entries[i + 1]
                if (
                    curr.score > 0 &&
                    next.score > 0 &&
                    curr.score - next.score <= 3 &&
                    next.defaultIdx < curr.defaultIdx
                ) {
                    entries[i] = next
                    entries[i + 1] = curr
                }
            }
        }
        return entries.map { it.key }
    }

    fun rankOfflineResults(
        query: String,
        artists: List<SearchItem.ArtistItem>,
        albums: List<SearchItem.AlbumItem>,
        tracks: List<SearchItem.TrackItem>,
    ): RankedOfflineResult {
        val rankedArtists = artists.mapIndexed { idx, item ->
            Triple(item, idx, scoreSearchMatch(query, item.name))
        }.sortedWith(compareByDescending<Triple<SearchItem.ArtistItem, Int, Int>> { it.third }.thenBy { it.second })

        val rankedAlbums = albums.mapIndexed { idx, item ->
            val score = max(
                scoreSearchMatch(query, item.title),
                scoreIndirectMatch(query, item.artist),
            )
            Triple(item, idx, score)
        }.sortedWith(compareByDescending<Triple<SearchItem.AlbumItem, Int, Int>> { it.third }.thenBy { it.second })

        val rankedTracks = tracks.mapIndexed { idx, item ->
            val score = max(
                scoreSearchMatch(query, item.title),
                scoreIndirectMatch(query, item.artist, item.album),
            )
            Triple(item, idx, score)
        }.sortedWith(compareByDescending<Triple<SearchItem.TrackItem, Int, Int>> { it.third }.thenBy { it.second })

        val order = computeSectionOrder(
            artistsScore = rankedArtists.firstOrNull()?.third ?: 0,
            albumsScore = rankedAlbums.firstOrNull()?.third ?: 0,
            tracksScore = rankedTracks.firstOrNull()?.third ?: 0,
        )

        return RankedOfflineResult(
            artists = rankedArtists.map { it.first },
            albums = rankedAlbums.map { it.first },
            tracks = rankedTracks.map { it.first },
            sectionOrder = order,
        )
    }
}

data class RankedOfflineResult(
    val artists: List<SearchItem.ArtistItem>,
    val albums: List<SearchItem.AlbumItem>,
    val tracks: List<SearchItem.TrackItem>,
    val sectionOrder: List<SearchSectionKey>,
)
