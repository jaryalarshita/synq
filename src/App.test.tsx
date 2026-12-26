import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import App from './App'
import { useSynqStore } from './store/useSynqStore'

describe('App — unsaved data notice', () => {
  beforeEach(() => {
    useSynqStore.setState({ activeTab: 'data', entities: [], generatedData: {}, isDataSaved: true })
  })

  it('appears only when the rows could not be saved', async () => {
    render(<App />)
    expect(screen.queryByText(/too large for browser storage/)).not.toBeInTheDocument()

    act(() => useSynqStore.setState({ isDataSaved: false }))
    expect(screen.getByText(/too large for browser storage/)).toBeInTheDocument()
  })
})

describe('App — data preview selection', () => {
  it('shows the first entity when rows exist but nothing was selected', () => {
    useSynqStore.setState({
      activeTab: 'data',
      entities: [{ id: 'u', name: 'Users', fields: [{ id: 'f', name: 'city', type: 'string' }] }],
      generatedData: { u: [{ id: 'u1', city: 'Oslo' }] }
    })
    render(<App />)

    expect(screen.getByText('Oslo')).toBeInTheDocument()
  })
})
