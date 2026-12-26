import { useState } from 'react'
import { Plus, Database, Loader2, Sparkles, Trash2 } from 'lucide-react'
import { DEFAULT_ROW_COUNT, useSynqStore } from '../../store/useSynqStore'
import { SAMPLE_TEMPLATE, SCHEMA_TEMPLATES, instantiateTemplate } from '../../engine/templates'
import EntityCard from './EntityCard'
import FieldModal from './FieldModal'

export default function SchemaCanvas() {
  const { entities, addEntity, loadSchema, setActiveTab, seed } = useSynqStore()

  const [isLoadingSample, setIsLoadingSample] = useState(false)
  const [sampleError, setSampleError] = useState('')

  // Modal control states
  const [isFieldModalOpen, setIsFieldModalOpen] = useState(false)
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null)
  const [selectedFieldId, setSelectedFieldId] = useState<string | undefined>(undefined)

  const handleAddEntity = () => {
    // Generate a unique default name
    const count = entities.length + 1
    let defaultName = `Entity_${count}`
    let suffix = 1
    
    while (entities.some((ent) => ent.name.toLowerCase() === defaultName.toLowerCase())) {
      defaultName = `Entity_${count}_${suffix}`
      suffix++
    }

    addEntity(defaultName)
  }

  // Loads a schema together with its rows, so a first-time visitor sees
  // working data in one click.
  const handleLoadSample = async () => {
    setSampleError('')
    setIsLoadingSample(true)
    try {
      const { generateSyntheticData } = await import('../../engine/dataGenerator')
      const sample = instantiateTemplate(SAMPLE_TEMPLATE)
      loadSchema(sample, generateSyntheticData(sample, DEFAULT_ROW_COUNT, { seed }))
      setActiveTab('data')
    } catch {
      setSampleError('Could not load the sample. Check your connection and try again.')
    } finally {
      setIsLoadingSample(false)
    }
  }

  const handleClearSchema = () => {
    if (window.confirm('Delete every entity and all generated data? This cannot be undone.')) {
      loadSchema([])
    }
  }

  const handleOpenAddField = (entityId: string) => {
    setSelectedEntityId(entityId)
    setSelectedFieldId(undefined)
    setIsFieldModalOpen(true)
  }

  const handleOpenEditField = (entityId: string, fieldId: string) => {
    setSelectedEntityId(entityId)
    setSelectedFieldId(fieldId)
    setIsFieldModalOpen(true)
  }

  const handleCloseModal = () => {
    setIsFieldModalOpen(false)
    setSelectedEntityId(null)
    setSelectedFieldId(undefined)
  }

  return (
    <div className="tab-pane">
      {/* Header Toolbar */}
      <div className="pane-header">
        <div>
          <h2>Schema Builder</h2>
          <p className="subtitle">Define your database entities, properties, and foreign-key relations.</p>
        </div>
        {entities.length > 0 && (
          <div className="schema-actions">
            <button className="btn btn-secondary" onClick={handleClearSchema}>
              <Trash2 size={16} />
              <span>Clear Schema</span>
            </button>
            <button className="btn btn-primary" onClick={handleAddEntity}>
              <Plus size={16} />
              <span>Add Entity</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Canvas Area */}
      {entities.length === 0 ? (
        <div className="empty-state schema-start">
          <div className="empty-icon-wrapper">
            <Database size={32} className="empty-icon animate-pulse" />
          </div>
          <h3>No Entities Defined</h3>
          <p>Load a sample store with data already generated, or design your own tables.</p>
          <div className="schema-actions">
            <button className="btn btn-primary btn-lg" onClick={handleLoadSample} disabled={isLoadingSample}>
              {isLoadingSample ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              <span>{isLoadingSample ? 'Loading...' : 'Load Sample'}</span>
            </button>
            <button className="btn btn-secondary btn-lg" onClick={handleAddEntity} disabled={isLoadingSample}>
              Create Entity
            </button>
          </div>
          {sampleError && <span className="error-text" role="alert">{sampleError}</span>}

          <div className="template-label">Or start from a template</div>
          <div className="template-grid">
            {SCHEMA_TEMPLATES.map((template) => (
              <button
                key={template.key}
                type="button"
                className="template-card"
                onClick={() => loadSchema(instantiateTemplate(template))}
                disabled={isLoadingSample}
              >
                <span className="template-title">{template.title}</span>
                <span className="template-desc">{template.description}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="schema-canvas-grid">
          {entities.map((entity) => (
            <EntityCard
              key={entity.id}
              entity={entity}
              onAddFieldClick={handleOpenAddField}
              onEditFieldClick={handleOpenEditField}
            />
          ))}
        </div>
      )}

      {/* Field Editor Dialog Modal */}
      {selectedEntityId && (
        <FieldModal
          isOpen={isFieldModalOpen}
          onClose={handleCloseModal}
          entityId={selectedEntityId}
          fieldIdToEdit={selectedFieldId}
        />
      )}
    </div>
  )
}
