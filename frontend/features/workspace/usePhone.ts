'use client'
import { useEffect, useState } from 'react'

const PHONE = '(max-width: 800px)'

/** True on the narrow layout that shows one surface at a time, kept in step with the window size. */
export function usePhone() {
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    const query = window.matchMedia(PHONE)
    const update = () => setPhone(query.matches)
    update(); query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return phone
}
