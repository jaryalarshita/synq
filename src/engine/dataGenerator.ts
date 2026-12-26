import { faker } from '@faker-js/faker'
import type { Entity, SchemaField } from '../store/useSynqStore'
import { getGenerationOrder } from './schemaGraph'
import { sampleDistribution, pickWeightedIndex } from './distributions'

// Re-exported so the generator remains the single entry point for callers
// that want both ordering and generation.
export { getGenerationOrder }

/** Splits `product_name` / `productName` into lowercase words. */
function splitWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/**
 * Matches whole words (or their simple plural) rather than substrings, so
 * "hotel" isn't read as "tel" nor "percentage" as "age".
 */
function includesWord(words: string[], candidates: string[]): boolean {
  return words.some((word) => candidates.some((c) => word === c || word === `${c}s`))
}

const PRODUCT_WORDS = ['product', 'item']
const COMPANY_WORDS = [
  'company', 'companies', 'org', 'organization', 'organisation', 'business', 'vendor',
  'supplier', 'merchant', 'brand', 'hotel', 'restaurant', 'store', 'shop'
]
const CATEGORY_WORDS = ['category', 'categories', 'department']

/** Picks a text generator from the words in a string field's name. */
function generateTextByName(words: string[], entityName: string): string {
  const has = (...candidates: string[]) => includesWord(words, candidates)
  const joined = words.join('')

  if (joined.includes('username') || has('handle')) return faker.internet.username()

  if (joined.endsWith('name')) {
    if (has('first', 'firstname')) return faker.person.firstName()
    if (has('last', 'lastname', 'surname')) return faker.person.lastName()
    if (has('file', 'filename')) return faker.system.fileName()
    if (has('city')) return faker.location.city()
    if (has('country')) return faker.location.country()
    if (has('street')) return faker.location.street()

    // A bare "name" says nothing by itself, so the table supplies the context:
    // Products.name is a product, Users.name is a person.
    const subject = joined === 'name' ? splitWords(entityName) : words
    if (includesWord(subject, PRODUCT_WORDS)) return faker.commerce.productName()
    if (includesWord(subject, COMPANY_WORDS)) return faker.company.name()
    if (includesWord(subject, CATEGORY_WORDS)) return faker.commerce.department()
    return faker.person.fullName()
  }

  if (has('title', 'subject', 'headline', 'subtitle')) return faker.lorem.sentence({ min: 3, max: 6 })
  if (has('desc', 'description', 'bio', 'biography', 'summary')) return faker.lorem.paragraph()
  if (has('content', 'body', 'message', 'comment', 'note', 'caption')) return faker.lorem.sentence()
  if (has('phone', 'tel', 'telephone', 'mobile') || joined.includes('phone')) return faker.phone.number()
  if (has('email')) return faker.internet.email().toLowerCase()
  if (has('ip')) return faker.internet.ip()
  if (has('city', 'cities')) return faker.location.city()
  if (has('country', 'countries')) return faker.location.country()
  if (joined.includes('address') || has('street')) return faker.location.streetAddress()
  if (has(...COMPANY_WORDS)) return faker.company.name()
  if (has(...PRODUCT_WORDS)) return faker.commerce.productName()
  if (has(...CATEGORY_WORDS)) return faker.commerce.department()

  return faker.lorem.word()
}

/** Draws from Faker's generator so distributions follow the same seed. */
const seededRandom = () => faker.number.float()

/**
 * "Now" for seeded runs. Dates are generated relative to this, so the real
 * clock would make the same seed give different dates tomorrow.
 */
const SEEDED_REF_DATE = new Date('2026-01-01T00:00:00Z')

export interface GenerateOptions {
  /** Same seed and schema give identical data; null or unset is random. */
  seed?: number | null
}

/**
 * Generates a realistic mock value based on the schema field type and optional metadata.
 */
function generateFieldValue(
  field: SchemaField,
  generatedData: Record<string, any[]>,
  entityName: string,
  refDate: Date
): any {
  const words = splitWords(field.name)
  const hasWord = (...candidates: string[]) => includesWord(words, candidates)

  switch (field.type) {
    case 'uuid':
      return faker.string.uuid()

    case 'email':
      return faker.internet.email().toLowerCase()

    case 'number':
      // An explicit distribution wins over the name-based heuristics below.
      if (field.distribution) {
        return Math.round(sampleDistribution(field.distribution, seededRandom))
      }
      if (hasWord('age')) {
        return faker.number.int({ min: 18, max: 80 })
      }
      if (hasWord('percent', 'percentage', 'pct')) {
        return faker.number.int({ min: 0, max: 100 })
      }
      if (hasWord('quantity', 'qty', 'count', 'discount')) {
        return faker.number.int({ min: 1, max: 100 })
      }
      if (hasWord('year')) {
        return faker.number.int({ min: 2000, max: 2026 })
      }
      return faker.number.int({ min: 1, max: 99999 })

    case 'currency':
      if (field.distribution) {
        // Currency keeps two decimal places rather than rounding to an integer.
        return Math.round(sampleDistribution(field.distribution, seededRandom) * 100) / 100
      }
      return parseFloat(faker.finance.amount({ min: 5, max: 2000, dec: 2 }))

    case 'date':
      // Return YYYY-MM-DD
      return faker.date.past({ years: 2, refDate }).toISOString().split('T')[0]

    case 'boolean':
      return faker.datatype.boolean()

    case 'enum':
      if (field.options && field.options.length > 0) {
        // Weighted when configured, otherwise an even pick across the options.
        const index = pickWeightedIndex(field.weights, field.options.length, seededRandom)
        return field.options[index]
      }
      return null

    case 'foreign_key': {
      const targetEntityId = field.referenceEntityId
      if (!targetEntityId) return null
      const targetRows = generatedData[targetEntityId] || []
      if (targetRows.length === 0) {
        // Return null or placeholder if parent table generated nothing
        return null
      }
      // Pick a random row from target table and copy its ID
      const randomRow = targetRows[faker.number.int({ min: 0, max: targetRows.length - 1 })]
      return randomRow.id || null
    }

    case 'string':
    default:
      // A configured pattern takes priority over the name-based heuristics.
      if (field.pattern) {
        // Faker echoes a malformed pattern back verbatim rather than throwing,
        // which would fill the column with literal regex source. Validate it
        // first so a bad pattern yields NULL — an obvious signal in the grid.
        try {
          new RegExp(field.pattern)
        } catch {
          return null
        }
        return faker.helpers.fromRegExp(field.pattern)
      }
      return generateTextByName(words, entityName)
  }
}

/**
 * Main engine entry point. Generates records for each entity in dependency-resolved
 * order: the entity's own row count if it has one, otherwise `defaultCount`.
 */
export function generateSyntheticData(
  entities: Entity[],
  defaultCount: number,
  { seed }: GenerateOptions = {}
): Record<string, any[]> {
  if (entities.length === 0) return {}

  // Faker is a shared instance, so an unseeded run must re-randomise it or it
  // would carry on from an earlier seed.
  const isSeeded = seed !== null && seed !== undefined
  faker.seed(isSeeded ? seed : undefined)
  const refDate = isSeeded ? SEEDED_REF_DATE : new Date()

  // 1. Resolve generation order (detects circular references)
  const orderedEntities = getGenerationOrder(entities)
  const generatedData: Record<string, any[]> = {}

  // 2. Generate records for each entity in order
  for (const entity of orderedEntities) {
    const rows: any[] = []
    const rowCount = entity.rowCount ?? defaultCount

    for (let i = 0; i < rowCount; i++) {
      const record: Record<string, any> = {
        id: faker.string.uuid() // Every record has a standard UUID primary key 'id'
      }

      // Generate configured fields
      for (const field of entity.fields) {
        record[field.name] = generateFieldValue(field, generatedData, entity.name, refDate)
      }

      rows.push(record)
    }

    generatedData[entity.id] = rows
  }

  return generatedData
}
