import { expect, test, type Page, type Route } from '@playwright/test'

type TicketMessage = {
  id: number
  message: string
  is_staff_reply: boolean
  is_internal?: boolean
  created_at: string
}

type Ticket = {
  id: number
  ticket_number: string
  subject: string
  description: string
  status: string
  created_at: string
  updated_at: string
  messages?: TicketMessage[]
}

type MockOptions = {
  tickets?: Ticket[]
  createFailures?: number
  listFailure?: boolean
}

const apiOrigin = 'http://127.0.0.1:8787'
const authToken = 'support-test-token'

const corsHeaders = {
  'Access-Control-Allow-Origin': 'http://127.0.0.1:3000',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Forwarded-Host, Accept-Language',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
}

const user = {
  id: 7,
  username: 'alice',
  first_name: 'Alice',
  last_name: 'Shopper',
  email: 'alice@example.com'
}

function makeTicket(overrides: Partial<Ticket> = {}): Ticket {
  const id = overrides.id ?? 101

  return {
    id,
    ticket_number: `TKT-${id}`,
    subject: `Support request ${id}`,
    description: `Customer description ${id}`,
    status: 'open',
    created_at: '2026-12-01T01:00:00Z',
    updated_at: '2026-12-02T02:00:00Z',
    messages: [],
    ...overrides
  }
}

async function json(route: Route, body: unknown, status = 200) {
  await route.fulfill({ status, contentType: 'application/json', headers: corsHeaders, json: body })
}

async function mockAccountSupport(page: Page, options: MockOptions = {}) {
  let tickets = (options.tickets ?? []).map(ticket => structuredClone(ticket))
  let createFailures = options.createFailures ?? 0
  let listFailure = options.listFailure ?? false
  const createPayloads: Array<Record<string, unknown>> = []

  await page.addInitScript(({ key, token }) => localStorage.setItem(key, token), {
    key: `bfg_jwt:workspace:${apiOrigin}`,
    token: authToken
  })

  await page.route('**/api/v1/settings/storefront/**', async route => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders, body: '' })
    }

    return json(route, {
      site_name: 'Automation Shop',
      support_email: 'help@example.com',
      contact_phone: '09 555 0100',
      default_currency: 'NZD',
      default_language: 'en',
      languages: ['en'],
      allowed_color_modes: ['light'],
      theme: 'store',
      header_menus: [],
      footer_menus: []
    })
  })

  await page.route('**/api/v1/me/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const { pathname } = url

    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders, body: '' })
    }

    expect(request.headers().authorization).toBe(`Bearer ${authToken}`)

    if (pathname === '/api/v1/me/') return json(route, user)
    if (pathname === '/api/v1/me/dashboard-stats/') {
      return json(route, {
        wallet_balance: null,
        wallet_currency: 'NZD',
        order_counts: {},
        unread_messages_count: 0
      })
    }
    if (pathname === '/api/v1/me/support-options/') {
      return json(route, {
        support_notice: 'Replies are normally sent within one business day.',
        ticket_categories: [
          { value: 4, label: 'Delivery' },
          { value: 5, label: 'Payments' }
        ],
        ticket_priorities: [
          { value: 2, label: 'Normal' },
          { value: 3, label: 'Urgent' }
        ],
        ticket_statuses: []
      })
    }
    if (pathname === '/api/v1/me/tickets/' && request.method() === 'GET') {
      if (listFailure) {
        listFailure = false
        return json(route, { detail: 'Support service is temporarily unavailable.' }, 503)
      }
      return json(route, { count: tickets.length, results: tickets.map(({ messages: _messages, ...ticket }) => ticket) })
    }
    if (pathname === '/api/v1/me/tickets/' && request.method() === 'POST') {
      const payload = request.postDataJSON() as Record<string, unknown>
      createPayloads.push(payload)
      if (createFailures > 0) {
        createFailures -= 1
        return json(route, { detail: 'Please try submitting the ticket again.' }, 422)
      }

      const created = makeTicket({
        id: 999,
        ticket_number: 'TKT-999',
        subject: String(payload.subject),
        description: String(payload.description),
        status: 'new',
        created_at: '2026-12-08T01:00:00Z',
        updated_at: '2026-12-08T01:00:00Z'
      })
      // Keep the API's existing order to ensure the UI selects the created ticket by id,
      // rather than accidentally showing the first older open ticket.
      tickets = [...tickets, created]
      return json(route, created, 201)
    }

    const detailMatch = pathname.match(/^\/api\/v1\/me\/tickets\/(\d+)\/$/)
    if (detailMatch && request.method() === 'GET') {
      const ticket = tickets.find(candidate => candidate.id === Number(detailMatch[1]))
      return ticket ? json(route, ticket) : json(route, { detail: 'Ticket not found.' }, 404)
    }

    return json(route, { detail: `No mock configured for ${request.method()} ${pathname}` }, 500)
  })

  return { createPayloads }
}

test('shows open and closed conversations while hiding internal staff notes', async ({ page }) => {
  await mockAccountSupport(page, {
    tickets: [
      makeTicket({
        id: 101,
        ticket_number: 'TKT-101',
        subject: 'Damaged parcel',
        description: 'The parcel arrived with a crushed corner.',
        messages: [
          {
            id: 1,
            message: 'We have opened a carrier claim for you.',
            is_staff_reply: true,
            created_at: '2026-12-02T03:00:00Z'
          },
          {
            id: 2,
            message: 'Internal claim reference: CARRIER-77',
            is_staff_reply: true,
            is_internal: true,
            created_at: '2026-12-02T03:10:00Z'
          }
        ]
      }),
      makeTicket({ id: 102, subject: 'Payment confirmation', status: 'pending' }),
      makeTicket({ id: 103, subject: 'Old return request', status: 'resolved' })
    ]
  })

  await page.goto('/account/support')

  await expect(page.getByText('Replies are normally sent within one business day.')).toBeVisible()
  await expect(page.getByRole('tab', { name: /Open/ })).toContainText('2')
  await expect(page.getByRole('tab', { name: /Closed/ })).toContainText('1')
  await expect(page.getByText('The parcel arrived with a crushed corner.')).toBeVisible()
  await expect(page.getByText('We have opened a carrier claim for you.')).toBeVisible()
  await expect(page.getByText('Internal claim reference: CARRIER-77')).toHaveCount(0)
  await expect(page.getByText('Automation Shop')).toBeVisible()
  await expect(page.getByRole('link', { name: 'help@example.com' })).toHaveAttribute('href', 'mailto:help@example.com')
  await expect(page.getByRole('link', { name: '09 555 0100' })).toHaveAttribute('href', 'tel:095550100')

  await page.getByRole('tab', { name: /Closed/ }).click()
  await expect(page.getByText('Old return request')).toBeVisible()
  await expect(page.getByText('Resolved')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Follow up' })).toHaveCount(0)
})

test('creates a delivery ticket from an order link and selects the new conversation', async ({ page }) => {
  const api = await mockAccountSupport(page, {
    tickets: [makeTicket({ id: 201, subject: 'Existing open ticket' })]
  })

  await page.goto('/account/support?order=WEB-501&topic=delivery')
  await expect(page).toHaveURL(/\/account\/support$/)

  const dialog = page.getByRole('dialog', { name: 'New ticket' })
  await expect(dialog.getByLabel('Subject')).toHaveValue('Delivery problem with order WEB-501')
  await dialog.getByLabel('Description').fill('The tracking has not changed for five days.')
  await dialog.getByLabel('Category').click()
  await page.getByRole('option', { name: 'Delivery' }).click()
  await dialog.getByLabel('Priority').click()
  await page.getByRole('option', { name: 'Urgent' }).click()
  await dialog.getByRole('button', { name: 'Submit' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByText("Thanks, we've received your ticket.")).toBeVisible()
  await expect(page.getByText('TKT-999')).toBeVisible()
  await expect(page.getByText('The tracking has not changed for five days.')).toBeVisible()
  expect(api.createPayloads).toEqual([{
    subject: 'Delivery problem with order WEB-501',
    description: 'The tracking has not changed for five days.',
    category: 4,
    priority: 3
  }])
})

test('keeps the completed ticket draft after a failed submission and supports retry', async ({ page }) => {
  const api = await mockAccountSupport(page, { createFailures: 1 })

  await page.goto('/account/support?new=1')
  const dialog = page.getByRole('dialog', { name: 'New ticket' })
  await dialog.getByLabel('Subject').fill('Cannot download receipt')
  await dialog.getByLabel('Description').fill('The receipt download returns an error.')
  await dialog.getByRole('button', { name: 'Submit' }).click()

  await expect(page.getByText('Please try submitting the ticket again.')).toBeVisible()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Subject')).toHaveValue('Cannot download receipt')
  await expect(dialog.getByLabel('Description')).toHaveValue('The receipt download returns an error.')

  await dialog.getByRole('button', { name: 'Submit' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('TKT-999')).toBeVisible()
  expect(api.createPayloads).toHaveLength(2)
})

test('opens the closed tab automatically when every ticket is complete', async ({ page }) => {
  await mockAccountSupport(page, {
    tickets: [
      makeTicket({ id: 301, subject: 'Resolved delivery question', status: 'resolved' }),
      makeTicket({ id: 302, subject: 'Closed payment question', status: 'closed' })
    ]
  })

  await page.goto('/account/support')

  await expect(page.getByRole('tab', { name: /Closed/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Resolved delivery question')).toBeVisible()
  await expect(page.getByText('No open tickets')).toHaveCount(0)
})

test('shows a recoverable empty state when the ticket list cannot load', async ({ page }) => {
  await mockAccountSupport(page, { listFailure: true })

  await page.goto('/account/support')

  await expect(page.getByText('Support service is temporarily unavailable.')).toBeVisible()
  await expect(page.getByText('No open tickets')).toBeVisible()
  await page.getByRole('button', { name: 'New ticket' }).last().click()
  await expect(page.getByRole('dialog', { name: 'New ticket' })).toBeVisible()
})
