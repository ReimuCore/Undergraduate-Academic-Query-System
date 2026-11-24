import assert from 'node:assert/strict'
import test from 'node:test'
import { auditProfile } from '../src/personal/audit.ts'

test('counts passed courses once, including credits above a category minimum', () => {
  const record = (id, code, credits, grade, categoryId) => ({
    id, code, credits, grade, categoryId, invalid: false, matchedPlanCode: null,
  })
  const profile = {
    plan: {
      totalRequiredCredits: 30,
      categories: [{ id: 'personalized', name: '个性化课程', requiredCredits: 4 }],
      courses: [{ code: 'REQUIRED', required: true }],
    },
    records: [
      record('1', 'TMC001', 3, '不及格', 'personalized'),
      record('2', 'TMC001', 3, '合格', 'personalized'),
      record('3', 'TMC002', 4, '80', 'personalized'),
      record('4', 'REQUIRED', 2, '缓考', 'personalized'),
      record('5', 'UNKNOWN', 1, '90', null),
    ],
  }

  const result = auditProfile(profile)
  assert.equal(result.earnedCredits, 7)
  assert.equal(result.categories[0].earnedCredits, 7)
  assert.equal(result.categories[0].missingCredits, 0)
  assert.equal(result.missingCredits, 23)
  assert.deepEqual(result.missingRequired.map((course) => course.code), ['REQUIRED'])
  assert.deepEqual(result.pendingMapping.map((course) => course.code), ['UNKNOWN'])
  assert.deepEqual(result.pendingGrade.map((course) => course.code), ['REQUIRED'])
})
