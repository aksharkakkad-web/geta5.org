import { getSubject, getAllSubjects } from '@/utils/subjects'

describe('getSubject', () => {
  it('uses the published regular 2027 AP exam dates', () => {
    expect(Object.fromEntries(getAllSubjects().map(({ slug, examDate }) => [slug, examDate]))).toEqual({
      'ap-psychology': '2027-05-14',
      'ap-world-history': '2027-05-06',
      'ap-government': '2027-05-04',
      'ap-calculus-ab': '2027-05-10',
      'ap-precalculus': '2027-05-11',
      'ap-csp': '2027-05-14',
      'ap-calculus-bc': '2027-05-10',
      'ap-chemistry': '2027-05-06',
      'ap-comparative-government': '2027-05-14',
    })
  })

  it('returns the subject for a valid slug', () => {
    const s = getSubject('ap-psychology')
    expect(s).toBeDefined()
    expect(s!.name).toBe('AP Psychology')
    expect(s!.slug).toBe('ap-psychology')
  })

  it('returns undefined for an invalid slug', () => {
    expect(getSubject('ap-physics')).toBeUndefined()
    expect(getSubject('')).toBeUndefined()
    expect(getSubject('AP-PSYCHOLOGY')).toBeUndefined()
  })

  it('includes an ISO examDate string', () => {
    const s = getSubject('ap-chemistry')
    expect(s!.examDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('includes a non-empty units array', () => {
    const s = getSubject('ap-calculus-ab')
    expect(Array.isArray(s!.units)).toBe(true)
    expect(s!.units.length).toBeGreaterThan(0)
    expect(s!.units[0]).toHaveProperty('number')
    expect(s!.units[0]).toHaveProperty('name')
  })
})

describe('getAllSubjects', () => {
  it('every subject has required fields', () => {
    getAllSubjects().forEach(s => {
      expect(s.slug).toBeTruthy()
      expect(s.name).toBeTruthy()
      expect(s.examDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(s.units.length).toBeGreaterThan(0)
    })
  })

  it('unit counts match College Board curricula', () => {
    const counts: Record<string, number> = {
      'ap-psychology': 5,
      'ap-world-history': 9,
      'ap-government': 5,
      'ap-calculus-ab': 8,
      'ap-calculus-bc': 10,
      'ap-precalculus': 3,
      'ap-csp': 5,
      'ap-chemistry': 9,
      'ap-comparative-government': 5,
    }
    getAllSubjects().forEach(s => {
      expect(s.units).toHaveLength(counts[s.slug])
    })
  })
})
