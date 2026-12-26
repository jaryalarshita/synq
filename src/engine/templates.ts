import type { Entity, SchemaField } from '../store/useSynqStore'

/**
 * Ready-made schemas. Foreign keys name their target entity (`references`)
 * and are resolved to ids when a template is instantiated.
 */
type TemplateField = Omit<SchemaField, 'id' | 'referenceEntityId'> & { references?: string }

export interface SchemaTemplate {
  key: string
  title: string
  description: string
  entities: { name: string; rowCount: number; fields: TemplateField[] }[]
}

const fk = (name: string, references: string): TemplateField => ({ name, type: 'foreign_key', references })

const choice = (name: string, weighted: Record<string, number>): TemplateField => ({
  name,
  type: 'enum',
  options: Object.keys(weighted),
  weights: Object.values(weighted)
})

const between = (name: string, type: 'number' | 'currency', min: number, max: number): TemplateField => ({
  name,
  type,
  distribution: { kind: 'uniform', min, max }
})

export const SCHEMA_TEMPLATES: SchemaTemplate[] = [
  {
    key: 'ecommerce',
    title: 'E-Commerce',
    description: 'Customers, products and orders with line items',
    entities: [
      {
        name: 'Customers',
        rowCount: 100,
        fields: [
          { name: 'full_name', type: 'string' },
          { name: 'email', type: 'email' },
          { name: 'city', type: 'string' },
          { name: 'joined_at', type: 'date' }
        ]
      },
      {
        name: 'Products',
        rowCount: 50,
        fields: [
          { name: 'name', type: 'string' },
          { name: 'sku', type: 'string', pattern: '[A-Z]{3}-[0-9]{4}' },
          { name: 'category', type: 'string' },
          between('price', 'currency', 5, 250),
          { name: 'in_stock', type: 'boolean' }
        ]
      },
      {
        name: 'Orders',
        rowCount: 300,
        fields: [
          fk('customer_id', 'Customers'),
          choice('status', { delivered: 65, shipped: 15, pending: 12, cancelled: 8 }),
          { name: 'ordered_at', type: 'date' }
        ]
      },
      {
        name: 'Order_Items',
        rowCount: 800,
        fields: [
          fk('order_id', 'Orders'),
          fk('product_id', 'Products'),
          between('quantity', 'number', 1, 5)
        ]
      }
    ]
  },
  {
    key: 'fintech',
    title: 'FinTech',
    description: 'Customers, bank accounts and transactions',
    entities: [
      {
        name: 'Customers',
        rowCount: 100,
        fields: [
          { name: 'full_name', type: 'string' },
          { name: 'email', type: 'email' },
          { name: 'country', type: 'string' },
          choice('kyc_status', { verified: 85, pending: 12, rejected: 3 })
        ]
      },
      {
        name: 'Accounts',
        rowCount: 150,
        fields: [
          fk('customer_id', 'Customers'),
          { name: 'account_number', type: 'string', pattern: '[0-9]{10}' },
          choice('kind', { checking: 60, savings: 30, business: 10 }),
          {
            name: 'balance',
            type: 'currency',
            distribution: { kind: 'normal', mean: 5000, stdDev: 1500, min: 0 }
          }
        ]
      },
      {
        name: 'Transactions',
        rowCount: 800,
        fields: [
          fk('account_id', 'Accounts'),
          { name: 'merchant', type: 'string' },
          between('amount', 'currency', 1, 500),
          choice('direction', { debit: 75, credit: 25 }),
          choice('status', { settled: 90, pending: 7, failed: 3 }),
          { name: 'created_at', type: 'date' }
        ]
      }
    ]
  },
  {
    key: 'healthcare',
    title: 'Healthcare',
    description: 'Patients, doctors and appointments',
    entities: [
      {
        name: 'Patients',
        rowCount: 200,
        fields: [
          { name: 'full_name', type: 'string' },
          { name: 'age', type: 'number' },
          { name: 'phone', type: 'string' },
          choice('blood_type', { 'O+': 38, 'A+': 34, 'B+': 9, 'O-': 7, 'A-': 6, 'AB+': 3, 'B-': 2, 'AB-': 1 })
        ]
      },
      {
        name: 'Doctors',
        rowCount: 20,
        fields: [
          { name: 'full_name', type: 'string' },
          { name: 'email', type: 'email' },
          choice('specialty', { general: 50, cardiology: 15, dermatology: 15, pediatrics: 20 })
        ]
      },
      {
        name: 'Appointments',
        rowCount: 500,
        fields: [
          fk('patient_id', 'Patients'),
          fk('doctor_id', 'Doctors'),
          choice('status', { completed: 70, scheduled: 18, cancelled: 8, no_show: 4 }),
          { name: 'visit_date', type: 'date' },
          { name: 'notes', type: 'string' }
        ]
      }
    ]
  },
  {
    key: 'social',
    title: 'Social Media',
    description: 'Users, posts and comments',
    entities: [
      {
        name: 'Users',
        rowCount: 100,
        fields: [
          { name: 'username', type: 'string' },
          { name: 'email', type: 'email' },
          { name: 'bio', type: 'string' },
          choice('role', { member: 94, moderator: 5, admin: 1 })
        ]
      },
      {
        name: 'Posts',
        rowCount: 300,
        fields: [
          fk('author_id', 'Users'),
          { name: 'content', type: 'string' },
          between('likes', 'number', 0, 2000),
          { name: 'posted_at', type: 'date' }
        ]
      },
      {
        name: 'Comments',
        rowCount: 900,
        fields: [
          fk('post_id', 'Posts'),
          fk('author_id', 'Users'),
          { name: 'content', type: 'string' },
          { name: 'posted_at', type: 'date' }
        ]
      }
    ]
  }
]

/** The template behind the one-click "Load Sample" button. */
export const SAMPLE_TEMPLATE = SCHEMA_TEMPLATES[0]

/** Builds store-ready entities, with fresh ids, from a template. */
export function instantiateTemplate(template: SchemaTemplate): Entity[] {
  const idByName = new Map(template.entities.map((ent) => [ent.name, crypto.randomUUID() as string]))

  return template.entities.map((ent) => ({
    id: idByName.get(ent.name)!,
    name: ent.name,
    rowCount: ent.rowCount,
    fields: ent.fields.map(({ references, ...field }) => ({
      ...field,
      id: crypto.randomUUID(),
      ...(references && { referenceEntityId: idByName.get(references) })
    }))
  }))
}
