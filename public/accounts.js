const page = document.querySelector('#account-page');
const main = document.querySelector('main');
const nav = document.querySelector('#sidebar');
const menu = document.querySelector('#menu-toggle');
async function call(path, method = 'GET', body) {
  const response = await fetch('/api/' + path, { method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
function show(html) {
  main.hidden = true;
  page.hidden = false;
  page.innerHTML = html + '<p role="status" id="account-message"></p>';
}
function message(error) { document.querySelector('#account-message').textContent = error.message || error; }
menu.onclick = () => { nav.hidden = !nav.hidden; menu.setAttribute('aria-expanded', String(!nav.hidden)); };
document.querySelector('#logout').onclick = async () => { await call('logout', 'POST', {}); location.reload(); };
const fields = '<label>Username<input name="username" required maxlength="80" autocomplete="username"></label><label>Password<input name="password" type="password" required minlength="12" maxlength="128" autocomplete="current-password"></label>';
const nameField = '<label>Full name<input name="name" required maxlength="80"></label>';
const roles = '<label>Role<select name="role"><option>staff</option><option>manager</option><option>admin</option></select></label>';
async function navigate(target) {
  if (target === 'board') { page.hidden = true; main.hidden = false; return; }
  if (target === 'staff') {
    show('<h1>Staff accounts</h1><form id="staff-form">' + nameField + fields + roles + '<button class="primary">Add staff</button></form><h2>Accounts</h2><ul id="staff-list"></ul>');
    const users = await call('admin/staff');
    for (const user of users) {
      const item = document.createElement('li');
      item.textContent = user.name + ' · ' + user.username + ' · ' + user.role;
      document.querySelector('#staff-list').append(item);
    }
    document.querySelector('#staff-form').onsubmit = async event => {
      event.preventDefault();
      const button = event.target.querySelector('button');
      button.disabled = true;
      try { await call('admin/staff', 'POST', Object.fromEntries(new FormData(event.target))); await navigate('staff'); message('Staff account created.'); }
      catch (error) { message(error); } finally { button.disabled = false; }
    };
  } else {
    show('<h1>Role permissions</h1><p>Administrators manage staff and permissions and always have full access.</p><div id="role-list"></div>');
    for (const role of await call('admin/roles')) {
      if (role.name === 'admin') continue;
      const form = document.createElement('form');
      form.innerHTML = '<h2></h2><label><input type="checkbox" name="create_requests"> Create requests</label><label><input type="checkbox" name="change_status"> Mark ordered or rejected</label><button class="primary">Save permissions</button>';
      form.querySelector('h2').textContent = role.name;
      for (const key of ['create_requests','change_status']) form.elements[key].checked = !!role[key];
      form.onsubmit = async event => {
        event.preventDefault();
        const button = form.querySelector('button');
        button.disabled = true;
        try { await call('admin/roles', 'PATCH', { name: role.name, create_requests: form.elements.create_requests.checked, change_status: form.elements.change_status.checked }); message('Permissions saved.'); }
        catch (error) { message(error); } finally { button.disabled = false; }
      };
      document.querySelector('#role-list').append(form);
    }
  }
}
for (const button of nav.querySelectorAll('[data-page]')) button.onclick = () => navigate(button.dataset.page).catch(message);
async function init() {
  main.hidden = true;
  const state = await call('account');
  window.account = state.user;
  menu.hidden = !state.user;
  if (!state.user) {
    show('<h1>' + (state.setup ? 'Create administrator account' : 'Sign in') + '</h1><form id="login-form">' + (state.setup ? nameField : '') + fields + '<button class="primary">' + (state.setup ? 'Create administrator' : 'Sign in') + '</button></form>');
    document.querySelector('#login-form').onsubmit = async event => {
      event.preventDefault();
      const button = event.target.querySelector('button');
      button.disabled = true;
      try { await call(state.setup ? 'setup' : 'login', 'POST', Object.fromEntries(new FormData(event.target))); location.reload(); }
      catch (error) { message(error); button.disabled = false; }
    };
    return;
  }
  document.querySelector('#account-name').textContent = state.user.name;
  for (const item of nav.querySelectorAll('.admin-only')) item.hidden = state.user.role !== 'admin';
  document.querySelector('#new-request').hidden = !state.user.permissions.create_requests;
  await navigate('board');
  window.dispatchEvent(new Event('account-ready'));
}
init().catch(error => { show('<h1>Unable to load account</h1>'); message(error); });
