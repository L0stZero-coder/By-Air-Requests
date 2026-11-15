const page = document.querySelector('#account-page');
const main = document.querySelector('main');
const nav = document.querySelector('#sidebar');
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
document.querySelector('#logout').onclick = async () => { await call('logout', 'POST', {}); location.reload(); };
const fields = '<label>Username<input name="username" required maxlength="80" autocomplete="username"></label><label>Password<input name="password" type="password" required minlength="5" maxlength="128" autocomplete="current-password"></label>';
const permissionKeys = ['create_requests','change_status','delete_cards','view_navigation','create_staff'];
const nameField = '<label>Full name<input name="name" required maxlength="80"></label>';
const roles = '<label>Role<select name="role"><option>staff</option><option>manager</option><option>admin</option></select></label>';
async function navigate(target) {
  if (target === 'board') { page.hidden = true; main.hidden = false; return; }
  if (target === 'staff') {
    show('<p class="eyebrow">TEAM MANAGEMENT</p><h1>Staff accounts</h1><p class="muted">Manage your team and their access to the request board.</p><div class="staff-layout"><section class="staff-directory"><h2>Your team</h2><ul id="staff-list"></ul></section><form id="staff-form"><h2>Add an account</h2><p class="muted">Create sign-in details for a team member.</p>' + nameField + fields + roles + '<button class="primary">Create account</button></form></div>');
    if (window.account.role !== 'admin') {
      document.querySelector('[name="role"]').replaceChildren(new Option('staff', 'staff'));
    }
    const users = await call('admin/staff');
    for (const user of users) {
      const item = document.createElement('li');
      const identity = document.createElement('div');
      identity.className = 'staff-identity';
      const name = document.createElement('strong');
      name.textContent = user.name;
      const username = document.createElement('span');
      username.className = 'muted';
      username.textContent = '@' + user.username;
      const badge = document.createElement('span');
      badge.className = 'role-badge';
      badge.textContent = user.role;
      identity.append(name, username, badge);
      item.append(identity);
      const controls = document.createElement('div');
      controls.className = 'staff-controls';
      item.append(controls);
      if (window.account.role === 'admin') {
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Role for ' + user.name);
        for (const role of ['staff', 'manager', 'admin']) select.add(new Option(role, role));
        select.value = user.role;
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'secondary';
        save.textContent = 'Save role';
        save.disabled = true;
        select.onchange = () => { save.disabled = select.value === user.role; };
        save.onclick = async () => {
          save.disabled = select.disabled = true;
          try {
            await call('admin/staff/' + user.id, 'PATCH', { role: select.value });
            if (user.id === window.account.id) { location.reload(); return; }
            await navigate('staff');
            message('Role updated. Permissions apply immediately; the team member can refresh to update their controls.');
          } catch (error) {
            message(error);
            select.disabled = false;
            save.disabled = select.value === user.role;
          }
        };
        controls.append(select, save);
      }
      if (window.account.role === 'admin' && user.role !== 'admin') {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'reject';
        remove.textContent = 'Remove account';
        remove.setAttribute('aria-label', 'Remove account for ' + user.name);
        remove.onclick = async () => {
          if (!confirm('Remove ' + user.name + '’s account? Their access will end immediately. Their submitted cards will be kept.')) return;
          remove.disabled = true;
          try {
            await call('admin/staff/' + user.id, 'DELETE', {});
            item.remove();
            message('Account removed. Submitted cards have been kept.');
          } catch (error) {
            message(error);
            remove.disabled = false;
          }
        };
        controls.append(remove);
      }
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
    show('<h1>Role permissions</h1><p>Administrators always have full access and can delete any card. Other roles can delete only their own cards when permitted. Enable View navigation to make the Staff accounts page accessible.</p><div id="role-list"></div>');
    for (const role of await call('admin/roles')) {
      if (role.name === 'admin') continue;
      const form = document.createElement('form');
      form.innerHTML = '<h2></h2><label><input type="checkbox" name="create_requests"> Create requests</label><label><input type="checkbox" name="change_status"> Change request status (staff can only return to pending)</label><label><input type="checkbox" name="delete_cards"> Delete own cards</label><label><input type="checkbox" name="view_navigation"> View navigation</label><label><input type="checkbox" name="create_staff"> Create staff accounts</label><button class="primary">Save permissions</button>';
      form.querySelector('h2').textContent = role.name;
      for (const key of permissionKeys) form.elements[key].checked = !!role[key];
      form.onsubmit = async event => {
        event.preventDefault();
        const button = form.querySelector('button');
        button.disabled = true;
        try { await call('admin/roles', 'PATCH', { name: role.name, ...Object.fromEntries(permissionKeys.map(key => [key, form.elements[key].checked])) }); message('Permissions saved.'); }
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
  const isAdmin = state.user?.role === 'admin';
  const showNavigation = isAdmin || !!state.user?.permissions.view_navigation;
  nav.hidden = !showNavigation;
  document.body.classList.toggle('admin-layout', showNavigation);
  document.querySelector('#logout').hidden = !state.user;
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
  nav.querySelector('[data-page="staff"]').hidden = !state.user.permissions.create_staff;
  nav.querySelector('[data-page="roles"]').hidden = !isAdmin;
  document.querySelector('#new-request').hidden = !state.user.permissions.create_requests;
  await navigate('board');
  window.dispatchEvent(new Event('account-ready'));
}
init().catch(error => { show('<h1>Unable to load account</h1>'); message(error); });
