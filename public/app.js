const labels = { pending: 'Pending', ordered: 'Ordered', rejected: 'Rejected' };
const board = document.querySelector('#board');
const boardError = document.querySelector('#board-error');
const create = document.querySelector('#create-dialog');
const form = document.querySelector('#create-form');
const detail = document.querySelector('#detail-dialog');
const decisionButtons = [...detail.querySelectorAll('[data-status]')];
const deleteButton = document.querySelector('#delete-request');
const announcement = document.querySelector('#announcement');
let requests = [];
let selected;
let saving = false;
let refreshing = false;
let boardVersion = 0;

function errorMessage(element, message = '') {
  element.textContent = message;
  element.hidden = !message;
}

async function api(path = '', method = 'GET', body) {
  const response = await fetch('/api/requests' + path, {
    method,
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function renderBoard() {
  const focusedId = document.activeElement?.dataset?.id;
  const columns = Object.entries(labels).map(([status, label]) => {
    const column = document.querySelector('#column-template').content.firstElementChild.cloneNode(true);
    column.classList.add(status);
    column.querySelector('h2').textContent = label;
    const items = requests.filter((request) => request.status === status);
    column.querySelector('.count').textContent = items.length;
    const cards = column.querySelector('.cards');
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = `No ${label.toLowerCase()} requests`;
      cards.append(empty);
    }
    for (const request of items) {
      const card = document.createElement('button');
      card.className = `card ${status}`;
      card.type = 'button';
      card.dataset.id = request.id;
      const title = document.createElement('strong');
      title.textContent = request.product;
      const meta = document.createElement('span');
      meta.className = 'card-meta';
      meta.textContent = `#${request.id} · Qty ${request.quantity ?? '—'} · ${request.requester}`;
      card.append(title, meta);
      card.addEventListener('click', () => openDetails(request));
      cards.append(card);
    }
    return column;
  });
  board.replaceChildren(...columns);
  if (focusedId) focusCard(focusedId);
}

function focusCard(id) {
  board.querySelector(`[data-id="${id}"]`)?.focus({ preventScroll: true });
}

async function refresh() {
  if (refreshing || saving || !window.account) return;
  refreshing = true;
  const version = boardVersion;
  try {
    const next = await api();
    if (!saving && version === boardVersion &&
        (board.getAttribute('aria-busy') === 'true' || JSON.stringify(requests) !== JSON.stringify(next))) {
      requests = next;
      renderBoard();
    }
    errorMessage(boardError);
    board.setAttribute('aria-busy', 'false');
  } catch {
    errorMessage(boardError, 'Could not load requests. The board will retry automatically.');
  } finally {
    refreshing = false;
  }
}

function renderDetails(request) {
  selected = request;
  deleteButton.hidden = window.account?.role !== 'admin' && (!window.account?.permissions.delete_cards || request.user_id !== window.account?.id);
  detail.querySelector('#detail-reference').textContent = `REQUEST #${request.id}`;
  detail.querySelector('#detail-title').textContent = request.product;
  const badge = detail.querySelector('#detail-status');
  badge.className = `badge ${request.status}`;
  badge.textContent = labels[request.status];
  const date = (value) => new Date(value.replace(' ', 'T') + 'Z').toLocaleString();
  const fields = [
    ['Quantity', request.quantity ?? 'Not specified'], ['Requested by', request.requester],
    ['Submitted', date(request.created_at)], ['Notes', request.notes || '—'],
  ];
  if (request.updated_at) fields.push(['Decision updated', date(request.updated_at)]);
  detail.querySelector('#details').replaceChildren(...fields.flatMap(([label, value]) => {
    const term = document.createElement('dt');
    term.textContent = label;
    const description = document.createElement('dd');
    description.textContent = value;
    return [term, description];
  }));
  for (const button of decisionButtons) {
    const pending = button.dataset.status === 'pending';
    button.hidden = !window.account?.permissions.change_status ||
      (pending ? request.status === 'pending' : window.account?.role === 'staff');
    button.disabled = button.dataset.status === request.status;
  }
}

function openDetails(request) {
  renderDetails(request);
  errorMessage(detail.querySelector('.error'));
  detail.showModal();
}

function updateBoard(row) {
  boardVersion++;
  requests = [row, ...requests.filter((request) => request.id !== row.id)].sort((a, b) => b.id - a.id);
  renderBoard();
}

document.querySelector('#new-request').addEventListener('click', () => {
  form.reset();
  errorMessage(form.querySelector('.error'));
  create.showModal();
});
for (const dialog of [create, detail]) {
  for (const button of dialog.querySelectorAll('.close, .cancel')) {
    button.addEventListener('click', () => { if (!saving) dialog.close(); });
  }
  dialog.addEventListener('cancel', (event) => { if (saving) event.preventDefault(); });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saving) return;
  const submit = form.querySelector('[type="submit"]');
  const values = Object.fromEntries(new FormData(form));
  saving = submit.disabled = true;
  errorMessage(form.querySelector('.error'));
  try {
    const row = await api('', 'POST', { ...values, quantity: values.quantity === '' ? null : Number(values.quantity) });
    updateBoard(row);
    create.close();
    focusCard(row.id);
    announcement.textContent = `Request #${row.id} created and pending.`;
  } catch (error) {
    errorMessage(form.querySelector('.error'), error.message);
  } finally {
    saving = submit.disabled = false;
  }
});

for (const button of decisionButtons) {
  button.addEventListener('click', async () => {
    if (saving) return;
    const { id, status: previousStatus } = selected;
    saving = true;
    for (const action of decisionButtons) action.disabled = true;
    errorMessage(detail.querySelector('.error'));
    try {
      const row = await api(`/${id}/status`, 'PATCH', { status: button.dataset.status, previousStatus });
      updateBoard(row);
      detail.close();
      focusCard(id);
      announcement.textContent = `Request #${id} marked ${labels[row.status].toLowerCase()}.`;
    } catch (error) {
      errorMessage(detail.querySelector('.error'), error.message);
      try {
        const latest = (await api()).find((request) => request.id === id);
        if (latest) {
          updateBoard(latest);
          renderDetails(latest);
        }
      } catch {
        // Keep the dialog open so the user can retry.
      }
    } finally {
      saving = false;
      for (const action of decisionButtons) action.disabled = !window.account?.permissions.change_status || action.dataset.status === selected.status;
    }
  });
}

deleteButton.addEventListener('click', async () => {
  if (saving || !confirm('Delete this card permanently?')) return;
  const id = selected.id;
  saving = deleteButton.disabled = true;
  for (const button of decisionButtons) button.disabled = true;
  errorMessage(detail.querySelector('.error'));
  try {
    await api(`/${id}`, 'DELETE', {});
    boardVersion++;
    requests = requests.filter(request => request.id !== id);
    renderBoard();
    detail.close();
    document.querySelector('#new-request').focus();
    announcement.textContent = `Request #${id} deleted.`;
  } catch (error) {
    errorMessage(detail.querySelector('.error'), error.message);
  } finally {
    saving = deleteButton.disabled = false;
    renderDetails(selected);
  }
});

window.addEventListener('account-ready', refresh);
setInterval(refresh, 5000);
