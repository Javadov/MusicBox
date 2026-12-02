// Inbjudningar och delning: länk till rummet, dela via telefonens delningsmeny, annars kopiera.
import { track } from './analytics'

/** Länk som öppnar appen direkt i rummet */
export const inviteUrl = (code: string) => `${location.origin}/?join=${code}`
/** Länk till appen från ett delat resultatkort (syns som "kom via resultatkort" i adminpanelen) */
export const appUrl = () => `${location.origin}/?ref=card`

/** Läser och tar bort ?join=1234 / ?ref=… ur adressen (så att en omladdning inte går med igen). */
export function takeLinkParams(href = location.href, replace = true): { join: string | null; ref: string | null; open: string | null } {
  try {
    const url = new URL(href)
    const join = url.searchParams.get('join')
    const ref = url.searchParams.get('ref')
    const open = url.searchParams.get('open') // från en notis: ?open=daily
    if (join === null && ref === null && open === null) return { join: null, ref: null, open: null }
    url.searchParams.delete('join')
    url.searchParams.delete('ref')
    url.searchParams.delete('open')
    if (replace) history.replaceState(history.state, '', url.pathname + url.search + url.hash)
    return {
      join: join && /^\d{4}$/.test(join) ? join : null,
      ref: join ? 'invite' : ref?.slice(0, 16) ?? null,
      open: open === 'daily' ? 'daily' : null,
    }
  } catch {
    return { join: null, ref: null, open: null }
  }
}

/** Delningsmenyn (WhatsApp, SMS …) – annars kopieras länken. Svarar 'shared', 'copied' eller 'cancelled'. */
export async function shareLink(url: string, text: string): Promise<'shared' | 'copied' | 'cancelled'> {
  if (navigator.share) {
    try {
      await navigator.share(url ? { text, url } : { text })
      return 'shared'
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled'
    }
  }
  try {
    await navigator.clipboard.writeText(url ? `${text} ${url}` : text)
  } catch {
    /* äldre webbläsare – inget mer att göra */
  }
  return 'copied'
}

/** Dela en bild (resultatkortet). Utan stöd för filer laddas bilden ner i stället. */
export async function shareImage(blob: Blob, name: string, text: string): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], name, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text })
      track('share_result', { method: 'share' })
      return 'shared'
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled'
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  track('share_result', { method: 'download' })
  return 'saved'
}
