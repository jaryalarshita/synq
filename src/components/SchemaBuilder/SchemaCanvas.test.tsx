import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SchemaCanvas from './SchemaCanvas'
import { useSynqStore } from '../../store/useSynqStore'

beforeEach(() => {
  useSynqStore.setState({ entities: [], generatedData: {} })
})

describe('SchemaCanvas', () => {
  it('shows the empty state with no entities defined', () => {
    render(<SchemaCanvas />)

    expect(screen.getByText('No Entities Defined')).toBeInTheDocument()
  })

  it('creates a uniquely-named entity per click, avoiding name collisions', async () => {
    const user = userEvent.setup()
    render(<SchemaCanvas />)

    await user.click(screen.getByText('Create Entity'))
    await user.click(await screen.findByText('Add Entity'))

    const names = useSynqStore.getState().entities.map((e) => e.name)
    expect(names).toEqual(['Entity_1', 'Entity_2'])
  })
})

describe('SchemaCanvas — starting points', () => {
  beforeEach(() => {
    useSynqStore.setState({ activeTab: 'schema' })
  })

  it('loads a template schema without generating rows', async () => {
    const user = userEvent.setup()
    render(<SchemaCanvas />)

    await user.click(screen.getByRole('button', { name: /FinTech/ }))

    const { entities, generatedData, activeTab } = useSynqStore.getState()
    expect(entities.map((e) => e.name)).toEqual(['Customers', 'Accounts', 'Transactions'])
    expect(generatedData).toEqual({})
    expect(activeTab).toBe('schema')
  })

  it('loads the sample with rows and opens the data preview', async () => {
    const user = userEvent.setup()
    render(<SchemaCanvas />)

    await user.click(screen.getByRole('button', { name: 'Load Sample' }))
    await waitFor(() => expect(useSynqStore.getState().activeTab).toBe('data'))

    const { entities, generatedData } = useSynqStore.getState()
    expect(entities).toHaveLength(4)
    expect(entities.every((e) => generatedData[e.id].length === e.rowCount)).toBe(true)
  })

  it('clears the schema only after confirmation', async () => {
    const user = userEvent.setup()
    useSynqStore.setState({ entities: [{ id: 'a', name: 'Users', fields: [] }], generatedData: { a: [{ id: '1' }] } })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<SchemaCanvas />)

    await user.click(screen.getByRole('button', { name: 'Clear Schema' }))
    expect(useSynqStore.getState().entities).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Clear Schema' }))
    expect(useSynqStore.getState().entities).toEqual([])
    expect(useSynqStore.getState().generatedData).toEqual({})
    confirm.mockRestore()
  })
})
