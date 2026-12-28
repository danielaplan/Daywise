// All Pages environments use the same D1 primary. A single conditional write
// allocates or reuses a slot atomically, including across concurrent isolates.
export interface WeatherQuota {
  prepare(sql: string): {
    run(): Promise<{success: boolean; meta: {changes: number}}>
  }
}

// The schema caps the table at 9,000 rows. Hold each reservation for 24 h
// plus a minute of dispatch margin. Never refund failures or ambiguous writes.
const reserve = `INSERT INTO open_meteo_slots(slot, reserved_at)
SELECT candidate, unixepoch()
FROM (
  SELECT coalesce(
    (SELECT slot FROM open_meteo_slots
     WHERE reserved_at <= unixepoch() - 86460
     ORDER BY reserved_at LIMIT 1),
    (SELECT coalesce(max(slot), 0) + 1 FROM open_meteo_slots)
  ) AS candidate
)
WHERE candidate <= 9000
ON CONFLICT(slot) DO UPDATE SET reserved_at = excluded.reserved_at
WHERE open_meteo_slots.reserved_at <= excluded.reserved_at - 86460`

export async function reserveOpenMeteo(db: WeatherQuota | undefined) {
  if (!db) return 'quota-unbound'
  try {
    const result = await db.prepare(reserve).run()
    if (!result.success) return 'quota-unavailable'
    if (result.meta.changes === 1) return 'reserved'
    return result.meta.changes === 0 ? 'quota-exhausted' : 'quota-unavailable'
  } catch {
    return 'quota-unavailable'
  }
}
