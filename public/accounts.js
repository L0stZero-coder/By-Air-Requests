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
const permissionKeys = ['create_requests','change_status','delete_cards','view_navigation','create_staff','change_staff_roles','delete_staff'];
const nameField = '<label>Full name<input name="name" required maxlength="80"></label>';
const roles = '<label>Role<select name="role"><option>staff</option><option>manager</option><option>admin</option></select></label>';
async function navigate(target) {
  if (target === 'board') { page.hidden = true; main.hidden = false; return; }
  if (target === 'staff') {
    show('<p class="eyebrow">TEAM MANAGEMENT</p><h1>Staff accounts</h1><p class="muted">Manage your team and their access to the request board.</p><div class="staff-layout"><section class="staff-directory"><h2>Your team</h2><ul id="staff-list"></ul></section><form id="staff-form"><h2>Add an account</h2><p class="muted">Create sign-in details for a team member.</p>' + nameField + fields + roles + '<button class="primary">Create account</button></form></div>');
    if (window.account.role !== 'admin') {
      document.querySelector('[name="role"]').replaceChildren(new Option('staff', 'staff'));
    }
    document.querySelector('#staff-form').hidden = !window.account.permissions.create_staff;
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
      if (window.account.permissions.change_staff_roles && (window.account.role === 'admin' || (user.role !== 'admin' && user.id !== window.account.id))) {
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Role for ' + user.name);
        for (const role of (window.account.role === 'admin' ? ['staff', 'manager', 'admin'] : ['staff', 'manager'])) select.add(new Option(role, role));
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
      if (window.account.permissions.delete_staff && user.role !== 'admin' && user.id !== window.account.id) {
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
    show('<p class="eyebrow">ACCESS MANAGEMENT</p><h1>Role permissions</h1><p class="muted">Choose what each role can do across the request board and team pages.</p><aside class="admin-access"><span class="role-badge">Administrator</span><div><strong>Full access</strong><p>Administrators manage accounts and permissions, and can update or delete any card.</p></div></aside><div id="role-list" class="permission-grid"></div>');
    for (const role of await call('admin/roles')) {
      if (role.name === 'admin') continue;
      const form = document.createElement('form');
      form.className = 'permission-card';
      form.innerHTML = '<header class="permission-heading"><div><h2></h2><p class="muted role-description"></p></div><span class="permission-count"></span></header><fieldset><legend>Request board</legend><div class="request-permissions"></div></fieldset><fieldset><legend>Team &amp; navigation</legend><div class="team-permissions"></div></fieldset><footer class="permission-footer"><span class="permission-feedback" role="status">Changes apply to everyone in this role.</span><button class="primary">Save permissions</button></footer>';
      form.querySelector('.role-description').textContent = role.name === 'staff' ? 'Everyday product requests and team access.' : 'Request decisions and team coordination.';
      const descriptions = [
        ['create_requests', 'Create requests', 'Submit new products for air delivery.', 'request'],
        ['change_status', 'Change request status', role.name === 'staff' ? 'Return ordered or rejected cards to pending.' : 'Mark cards ordered, rejected or pending.', 'request'],
        ['delete_cards', 'Delete own cards', 'Remove cards submitted by this account.', 'request'],
        ['view_navigation', 'View navigation', 'Show the navigation panel and available pages.', 'team'],
        ['change_staff_roles', 'Change account roles', 'Switch other accounts between Staff and Manager. Administrator roles require an admin.', 'team'],
        ['delete_staff', 'Remove staff accounts', 'Remove other non-admin accounts and end their access.', 'team'],
        ['create_staff', 'Create staff accounts', 'Add staff logins. Enable View navigation to access the page.', 'team'],
      ];
      for (const [key, title, description, group] of descriptions) {
        const label = document.createElement('label');
        label.className = 'permission-option';
        const text = document.createElement('span');
        const heading = document.createElement('strong');
        heading.textContent = title;
        const help = document.createElement('small');
        help.textContent = description;
        text.append(heading, help);
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.name = key;
        label.append(text, input);
        form.querySelector('.' + group + '-permissions').append(label);
      }
      const count = () => {
        form.querySelector('.permission-count').textContent = permissionKeys.filter(key => form.elements[key].checked).length + ' / ' + permissionKeys.length + ' enabled';
      };
      form.onchange = () => {
        count();
        form.querySelector('.permission-feedback').textContent = 'Unsaved changes';
      };
      form.querySelector('h2').textContent = role.name;
      for (const key of permissionKeys) form.elements[key].checked = !!role[key];
      count();
      form.onsubmit = async event => {
        event.preventDefault();
        const button = form.querySelector('button');
        button.disabled = true;
        const feedback = form.querySelector('.permission-feedback');
        const inputs = [...form.querySelectorAll('input')];
        inputs.forEach(input => { input.disabled = true; });
        button.textContent = 'Saving…';
        try {
          await call('admin/roles', 'PATCH', { name: role.name, ...Object.fromEntries(permissionKeys.map(key => [key, form.elements[key].checked])) });
          feedback.textContent = 'Permissions saved';
        } catch (error) {
          feedback.textContent = error.message;
        } finally {
          inputs.forEach(input => { input.disabled = false; });
          button.disabled = false;
          button.textContent = 'Save permissions';
        }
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
  nav.querySelector('[data-page="staff"]').hidden = !['create_staff', 'change_staff_roles', 'delete_staff'].some(key => state.user.permissions[key]);
  nav.querySelector('[data-page="roles"]').hidden = !isAdmin;
  document.querySelector('#new-request').hidden = !state.user.permissions.create_requests;
  await navigate('board');
  window.dispatchEvent(new Event('account-ready'));
}
init().catch(error => { show('<h1>Unable to load account</h1>'); message(error); });
