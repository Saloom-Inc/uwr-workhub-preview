import { useSearchParams } from 'react-router-dom'

/** Keeps what is open in the address (?open=id), so links can open it, Back closes it, and a refresh keeps it. */
export function useOpenParam(name = 'open') {
  const [params, setParams] = useSearchParams()
  const set = (id) => setParams((p) => { const next = new URLSearchParams(p); if (id) next.set(name, id); else next.delete(name); return next }, { replace: !id })
  return [params.get(name) || '', set]
}
