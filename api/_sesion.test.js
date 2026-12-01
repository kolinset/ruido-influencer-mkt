import { describe, it, expect, afterEach } from 'vitest'
import { esDeLaAgencia } from './_sesion.js'

describe('quién es de la agencia', () => {
  afterEach(() => { delete process.env.ADMIN_EMAILS })
  it('con ADMIN_EMAILS solo entran esos emails', () => {
    process.env.ADMIN_EMAILS = 'lucas@kolinset.com, Nico@kolinset.com'
    expect(esDeLaAgencia({ email: 'nico@kolinset.com', created_at: '2027-01-01' })).toBe(true)
    expect(esDeLaAgencia({ email: 'intruso@kolinset.com', created_at: '2020-01-01' })).toBe(false)
  })
  it('sin ADMIN_EMAILS, una cuenta recién registrada no entra', () => {
    expect(esDeLaAgencia({ email: 'a@b.com', created_at: '2025-05-01T00:00:00Z' })).toBe(true)
    expect(esDeLaAgencia({ email: 'a@b.com', created_at: '2026-12-01T10:00:00Z' })).toBe(false)
    expect(esDeLaAgencia(null)).toBe(false)
  })
})
