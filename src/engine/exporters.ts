import type { Entity, SchemaField } from '../store/useSynqStore'
import { getGenerationOrder } from './schemaGraph'

/**
 * Triggers a browser file download using a generated URL Blob.
 */
export function exportToFile(content: string, fileName: string, mimeType: string) {
  triggerFileDownload(content, fileName, mimeType)
}

function triggerFileDownload(content: string, fileName: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', fileName)
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/**
 * Exports data object to JSON format.
 */
export function exportToJSON(data: any, fileName: string) {
  const content = JSON.stringify(data, null, 2)
  triggerFileDownload(content, fileName, 'application/json;charset=utf-8;')
}

/**
 * Helper to escape and format a cell value for CSV formatting.
 */
function formatCSVCell(value: any): string {
  if (value === null || value === undefined) return ''
  
  const stringVal = typeof value === 'object' ? JSON.stringify(value) : String(value)

  // If the value contains quotes, commas, or newlines, escape quotes by doubling them and wrap in double quotes
  if (stringVal.includes('"') || stringVal.includes(',') || stringVal.includes('\n') || stringVal.includes('\r')) {
    return `"${stringVal.replace(/"/g, '""')}"`
  }

  return stringVal
}

/**
 * Exports columns and rows to CSV format.
 */
export function exportToCSV(headers: string[], rows: any[], fileName: string) {
  const headerLine = headers.join(',')
  const rowLines = rows.map((row) => 
    headers.map((header) => formatCSVCell(row[header])).join(',')
  )

  const csvContent = [headerLine, ...rowLines].join('\n')
  triggerFileDownload(csvContent, fileName, 'text/csv;charset=utf-8;')
}

/**
 * Formats a javascript value into SQL value representation.
 */
function formatSQLValue(value: any, type: string): string {
  if (value === null || value === undefined) {
    return 'NULL'
  }

  switch (type) {
    case 'number':
    case 'currency': {
      if (typeof value === 'number' && !isNaN(value)) {
        return String(value)
      }
      const parsedNum = parseFloat(value)
      return isNaN(parsedNum) ? 'NULL' : String(parsedNum)
    }

    case 'boolean':
      return value ? 'TRUE' : 'FALSE'

    case 'uuid':
    case 'email':
    case 'date':
    case 'enum':
    case 'foreign_key':
    case 'string':
    default: {
      // Double the single quotes to escape them in SQL string literal
      const escaped = String(value).replace(/'/g, "''")
      return `'${escaped}'`
    }
  }
}

/**
 * Words that can't be used as bare identifiers in at least one common SQL
 * database, limited to ones plausible as a table or column name.
 */
const SQL_RESERVED_WORDS = new Set(
  `all analyze and any array as asc between both by case cast check collate column constraint
  create cross current_date current_time current_timestamp current_user database default delete
  desc describe distinct drop else end except exists explain false fetch for foreign from
  function grant group groups having in index inner insert intersect interval into is join key
  keys leading left like limit lock match natural not null offset on only or order outer over
  partition primary procedure range rank read recursive references release rename repeat replace
  returning right row rows schema select session_user set some system table then to trailing
  transaction trigger true union unique update usage use user using values view when where
  window with write`.split(/\s+/)
)

/**
 * Quotes an identifier only when it is a reserved word. Quoting everything
 * would make names case-sensitive in Postgres and break inserts into tables
 * that were created with unquoted camelCase columns.
 */
function formatSQLIdentifier(name: string): string {
  return SQL_RESERVED_WORDS.has(name.toLowerCase()) ? `"${name}"` : name
}

/**
 * Column type for a field, limited to types that Postgres, MySQL and SQLite
 * all accept.
 */
function sqlColumnType(field: SchemaField, rows: any[]): string {
  switch (field.type) {
    case 'uuid':
    case 'foreign_key':
      return 'VARCHAR(36)'
    case 'email':
    case 'enum':
      return 'VARCHAR(255)'
    case 'number': {
      // Generated numbers are whole, but POSTed or very large ones may not
      // fit an INTEGER column.
      const fitsInteger = rows.every((row) => {
        const value = Number(row[field.name] ?? 0)
        return isNaN(value) || (Number.isInteger(value) && Math.abs(value) <= 2147483647)
      })
      return fitsInteger ? 'INTEGER' : 'DOUBLE PRECISION'
    }
    case 'currency':
      return 'DECIMAL(18, 2)'
    case 'date':
      return 'DATE'
    case 'boolean':
      return 'BOOLEAN'
    case 'string':
    default:
      return 'TEXT'
  }
}

/** Builds the CREATE TABLE statement for one entity. */
function createTableStatement(entity: Entity, exported: Entity[], rows: any[]): string {
  const definitions = ['id VARCHAR(36) PRIMARY KEY']

  for (const field of entity.fields) {
    definitions.push(`${formatSQLIdentifier(field.name)} ${sqlColumnType(field, rows)}`)
  }

  for (const field of entity.fields) {
    if (field.type !== 'foreign_key') continue
    // A single-table export can't reference a table the file doesn't create
    const target = exported.find((ent) => ent.id === field.referenceEntityId)
    if (!target) continue
    definitions.push(
      `FOREIGN KEY (${formatSQLIdentifier(field.name)}) REFERENCES ${formatSQLIdentifier(target.name.toLowerCase())} (id)`
    )
  }

  const tableName = formatSQLIdentifier(entity.name.toLowerCase())
  return `CREATE TABLE IF NOT EXISTS ${tableName} (\n  ${definitions.join(',\n  ')}\n);`
}

/**
 * Exports generated data to a SQL file that creates each table and inserts its
 * rows. Tables are topologically sorted (getGenerationOrder) so a parent always
 * exists before the children that reference it.
 */
export function exportToSQL(
  entities: Entity[],
  generatedData: Record<string, any[]>,
  fileName: string
) {
  // 1. Resolve tables in dependency order
  const orderedEntities = getGenerationOrder(entities)
  const sqlStatements: string[] = []

  sqlStatements.push('-- Generated by Synq Relational Synthetic Data Engine')
  sqlStatements.push(`-- Exported on: ${new Date().toISOString()}`)
  sqlStatements.push('')

  for (const entity of orderedEntities) {
    const rows = generatedData[entity.id] || []
    // Columns: ID + other configured field names
    const columns = ['id', ...entity.fields.map((f) => f.name)]
    const tableName = entity.name.toLowerCase()

    sqlStatements.push(`-- Table: ${tableName}`)
    sqlStatements.push(createTableStatement(entity, orderedEntities, rows))

    // Split SQL inserts into chunks of 500 rows for query limits safety
    const chunkSize = 500
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunkRows = rows.slice(i, i + chunkSize)
      
      const insertHeader = `INSERT INTO ${formatSQLIdentifier(tableName)} (${columns.map(formatSQLIdentifier).join(', ')}) VALUES`
      const valuesLines = chunkRows.map((row) => {
        const fieldValues = columns.map((colName) => {
          if (colName === 'id') {
            return formatSQLValue(row.id, 'uuid')
          }
          const field = entity.fields.find((f) => f.name === colName)
          const fieldType = field?.type || 'string'
          return formatSQLValue(row[colName], fieldType)
        })
        return `  (${fieldValues.join(', ')})`
      })

      sqlStatements.push(`${insertHeader}\n${valuesLines.join(',\n')};`)
    }
    sqlStatements.push('')
  }

  triggerFileDownload(sqlStatements.join('\n'), fileName, 'text/plain;charset=utf-8;')
}
