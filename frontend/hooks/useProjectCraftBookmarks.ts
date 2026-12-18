'use client'

import { useState, useEffect, useCallback } from 'react'
import type { Bookmark, BookmarkType } from '@/types/bookmark'

const STORAGE_KEY = 'projectcraft_bookmarks'

function loadAll(): Record<BookmarkType, Bookmark[]> {
  if (typeof window === 'undefined') return { project: [], resource: [] }
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
    // Anything but the saved shape (another app's value, a hand edit) starts the bookmarks afresh.
    const list = (key: BookmarkType) => parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>)[key]) ? (parsed as Record<BookmarkType, Bookmark[]>)[key] : []
    return { project: list('project'), resource: list('resource') }
  } catch {
    return { project: [], resource: [] }
  }
}

function saveAll(data: Record<BookmarkType, Bookmark[]>) {
  // Storage can be full or blocked (private browsing): the bookmark then lasts for this page only.
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)) } catch { /* Kept in memory. */ }
}

export function useProjectCraftBookmarks(type: BookmarkType) {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [isLoading, setIsLoading] = useState(true)

  const refreshBookmarks = useCallback(async (_type?: BookmarkType) => {
    const all = loadAll()
    setBookmarks(all[type] || [])
    setIsLoading(false)
  }, [type])

  useEffect(() => {
    refreshBookmarks()
  }, [refreshBookmarks])

  const addBookmark = useCallback(
    async (bookmarkType: BookmarkType, title: string, url: string): Promise<boolean> => {
      const all = loadAll()
      const list = all[bookmarkType] || []
      if (list.some((b) => b.url === url)) return true

      const bookmark: Bookmark = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        url,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }

      all[bookmarkType] = [...list, bookmark]
      saveAll(all)
      if (bookmarkType === type) setBookmarks(all[bookmarkType])
      return true
    },
    [type]
  )

  const removeBookmark = useCallback(
    async (bookmarkType: BookmarkType, bookmarkId: string): Promise<boolean> => {
      const all = loadAll()
      all[bookmarkType] = (all[bookmarkType] || []).filter((b) => b.id !== bookmarkId)
      saveAll(all)
      if (bookmarkType === type) setBookmarks(all[bookmarkType])
      return true
    },
    [type]
  )

  return { bookmarks, isLoading, addBookmark, removeBookmark, refreshBookmarks }
}
