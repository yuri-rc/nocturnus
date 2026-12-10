package com.nocturnus.app.data.offline

import org.junit.Assert.assertEquals
import org.junit.Test

class PersonalLibraryOutboxCoalescingTest {

    @Test
    fun `inserts new action when no pending action exists`() {
        assertEquals(
            OutboxCoalesceDecision.INSERT_NEW,
            PersonalLibraryOutboxCoalescer.decide(null, PersonalLibraryOutboxCoalescer.ACTION_SAVE_ALBUM),
        )
        assertEquals(
            OutboxCoalesceDecision.INSERT_NEW,
            PersonalLibraryOutboxCoalescer.decide(null, PersonalLibraryOutboxCoalescer.ACTION_FOLLOW_ARTIST),
        )
    }

    @Test
    fun `keeps existing when duplicate action is enqueued`() {
        assertEquals(
            OutboxCoalesceDecision.KEEP_EXISTING,
            PersonalLibraryOutboxCoalescer.decide(
                PersonalLibraryOutboxCoalescer.ACTION_SAVE_ALBUM,
                PersonalLibraryOutboxCoalescer.ACTION_SAVE_ALBUM,
            ),
        )
        assertEquals(
            OutboxCoalesceDecision.KEEP_EXISTING,
            PersonalLibraryOutboxCoalescer.decide(
                PersonalLibraryOutboxCoalescer.ACTION_UNFOLLOW_ARTIST,
                PersonalLibraryOutboxCoalescer.ACTION_UNFOLLOW_ARTIST,
            ),
        )
    }

    @Test
    fun `cancels opposite album save and unsave actions`() {
        assertEquals(
            OutboxCoalesceDecision.CANCEL_OPPOSITE,
            PersonalLibraryOutboxCoalescer.decide(
                PersonalLibraryOutboxCoalescer.ACTION_SAVE_ALBUM,
                PersonalLibraryOutboxCoalescer.ACTION_UNSAVE_ALBUM,
            ),
        )
        assertEquals(
            OutboxCoalesceDecision.CANCEL_OPPOSITE,
            PersonalLibraryOutboxCoalescer.decide(
                PersonalLibraryOutboxCoalescer.ACTION_UNSAVE_ALBUM,
                PersonalLibraryOutboxCoalescer.ACTION_SAVE_ALBUM,
            ),
        )
    }

    @Test
    fun `cancels opposite artist follow and unfollow actions`() {
        assertEquals(
            OutboxCoalesceDecision.CANCEL_OPPOSITE,
            PersonalLibraryOutboxCoalescer.decide(
                PersonalLibraryOutboxCoalescer.ACTION_FOLLOW_ARTIST,
                PersonalLibraryOutboxCoalescer.ACTION_UNFOLLOW_ARTIST,
            ),
        )
        assertEquals(
            OutboxCoalesceDecision.CANCEL_OPPOSITE,
            PersonalLibraryOutboxCoalescer.decide(
                PersonalLibraryOutboxCoalescer.ACTION_UNFOLLOW_ARTIST,
                PersonalLibraryOutboxCoalescer.ACTION_FOLLOW_ARTIST,
            ),
        )
    }

    @Test
    fun `generates distinct deterministic dedup keys per entity type`() {
        assertEquals("album_save:al-1", PersonalLibraryOutboxCoalescer.albumDedupKey("al-1"))
        assertEquals("artist_follow:ar-1", PersonalLibraryOutboxCoalescer.artistDedupKey("ar-1"))
    }
}
