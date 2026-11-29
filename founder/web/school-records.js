// The School app stores each timetable slot under class, weekday and period.
// Older Founder entries have no assigned weekday or period.
function founderTimetableRows(timetable) {
  const rows = [];
  for (const [key, value] of Object.entries(timetable || {})) {
    if (!value || typeof value !== 'object') continue;
    if (typeof value.className === 'string' || typeof value.subject === 'string') {
      rows.push({...value, _key: key});
      continue;
    }
    for (const [day, slots] of Object.entries(value)) {
      for (const [period, slot] of Object.entries(slots || {})) {
        if (slot && typeof slot === 'object') {
          rows.push({...slot, _key: [key, day, period].join('/'), className: key, day, period});
        }
      }
    }
  }
  return rows;
}

// Update only editable details. IDs, balances, receipts and historical links
// are maintained by the corresponding school workflows.
const founderRecordFields = {
  staff: {name: 'Full name', roleTitle: 'Designation', phone: 'Phone', baseSalary: 'Monthly salary'},
  diaries: {subject: 'Subject', classwork: 'Classwork', homework: 'Homework'},
  notices: {title: 'Notice title', message: 'Message'},
  admissions: {studentName: 'Student name', parentName: 'Parent name', phone: 'Phone', notes: 'Notes'},
  transport: {routeName: 'Route name', vehicleNo: 'Vehicle number', driverName: 'Driver name', driverPhone: 'Driver phone', stops: 'Stops'},
  libraryBooks: {title: 'Book title', author: 'Author'},
  examDatesheet: {subject: 'Subject', date: 'Exam date', timing: 'Exam time'},
  holidays: {title: 'Holiday name'}
};

function renderFounderRecords(body, code, sc) {
  const sections = {staff:'Staff directory', diaries:'Classwork and homework', notices:'General notices', admissions:'Admissions', transport:'Transport', libraryBooks:'Library books', examDatesheet:'Exam dates', holidays:'Holidays'};
  const section = state.recordSection || 'staff';
  const fields = founderRecordFields[section];
  const rows = Object.entries(sc[section] || {}).filter(([,row]) => row && typeof row === 'object');
  body.innerHTML = `<section class="rounded-2xl border p-4 space-y-4"><label>School records
    <select id="recordSection" class="border rounded-lg p-2">${Object.entries(sections).map(([key, label]) => `<option value="${key}" ${key === section ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    ${rows.map(([key, row]) => `<div class="flex justify-between border-t pt-2 gap-2"><span>${esc(row[Object.keys(fields)[0]] || key)} <small>${esc(row.className || row.roleTitle || row.date || '')}</small></span>
    <button type="button" class="oxford-btn rounded-lg px-3" data-record="${esc(key)}">Edit</button></div>`).join('') || '<p>No records for this school yet.</p>'}</section>`;
  body.querySelector('#recordSection').onchange = event => {
    state.recordSection = event.target.value;
    renderFounderRecords(body, code, sc);
  };
  body.querySelectorAll('[data-record]').forEach(button => button.onclick = () => {
    const key = button.dataset.record;
    const before = sc[section][key];
    const dialog = document.getElementById('recordEditor');
    const form = dialog.querySelector('form');
    dialog.querySelector('h3').textContent = sections[section] + ' · ' + code;
    dialog.querySelector('[data-fields]').innerHTML = Object.entries(fields).map(([field, label]) =>
      `<label class="block">${label}<input class="block w-full border rounded p-2" name="${field}" type="${field === 'baseSalary' ? 'number' : field === 'date' ? 'date' : 'text'}" ${field === 'baseSalary' ? 'min="0" step="any"' : ''} ${field === Object.keys(fields)[0] ? 'required' : ''} value="${esc(before[field] ?? '')}"></label>`
    ).join('');
    form.onsubmit = async event => {
      event.preventDefault();
      const patch = {};
      for (const field of Object.keys(fields)) {
        const input = form.elements.namedItem(field);
        const value = field === 'baseSalary' ? Number(input.value) : input.value.trim();
        if (value !== (before[field] ?? '')) patch[field] = value;
      }
      if (!Object.keys(patch).length) { dialog.close(); return; }
      const save = form.querySelector('[type=submit]');
      save.disabled = true;
      try {
        const record = ref(db, `schools_platform_v1/schools/${code}/${section}/${key}`);
        const result = await runTransaction(record, current => {
          if (!current || Object.keys(patch).some(field => current[field] !== before[field])) return;
          return {...current, ...patch};
        });
        if (!result.committed) throw Error('Record changed. Reopen it to edit the latest version.');
        await writeAudit(code, 'EDIT_SCHOOL_RECORD', section + '/' + key, {fields:Object.keys(patch)});
        dialog.close();
        showToast('Saved to Firebase.');
      } catch (err) { showSyncError(err.message); }
      finally { save.disabled = false; }
    };
    dialog.showModal();
  });
}
