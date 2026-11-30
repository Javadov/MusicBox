// Mobilens rörelsesensorer (lutning och skakning). iPhone kräver tillåtelse – frågas i ett tryck.
type PermissionFn = () => Promise<'granted' | 'denied'>
const Orientation = typeof window !== 'undefined' ? (window as unknown as { DeviceOrientationEvent?: { requestPermission?: PermissionFn } }).DeviceOrientationEvent : undefined
const Motion = typeof window !== 'undefined' ? (window as unknown as { DeviceMotionEvent?: { requestPermission?: PermissionFn } }).DeviceMotionEvent : undefined

/** Telefon/surfplatta med lutningssensor */
export const motionSupported =
  !!Orientation && typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

const KEY = 'ag-tilt'
export const tiltSaved = () => {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}
export const saveTilt = (on: boolean) => {
  try { on ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY) } catch { /* */ }
}

/** Måste anropas direkt i ett tryck. true = sensorerna får användas. */
export async function requestMotion(): Promise<boolean> {
  try {
    if (Orientation?.requestPermission) {
      const [o] = await Promise.all([Orientation.requestPermission(), Motion?.requestPermission?.().catch(() => 'denied')])
      return o !== 'denied' // 'prompt' (vissa Android-webbläsare) = försök ändå
    }
    return !!Orientation
  } catch {
    return false
  }
}
