const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
let yo, editando, usuarioId, vehiculos = [];

const tema = localStorage.getItem('tema') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
document.documentElement.dataset.theme = tema;
$('tema').onclick = () => {
  const n = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = n; localStorage.setItem('tema', n);
};
document.querySelectorAll('[data-cerrar]').forEach(b => b.onclick = () => b.closest('dialog').close());

function avisar(m){ document.querySelectorAll('dialog[open]').forEach(d => d.close()); $('aviso').textContent = m; $('aviso').hidden = !m; clearTimeout(avisar.t); avisar.t = setTimeout(() => $('aviso').hidden = true, 9000); }
function crear(tag, clase, texto){ const e = document.createElement(tag); e.className = clase; if (texto) e.textContent = texto; return e; }
function boton(texto, clase, accion){ const b = crear('button', 'btn ' + clase, texto); b.onclick = accion; return b; }
function confirmar(texto, accion){
  $('texto-ok').textContent = texto;
  $('si').disabled = false;
  $('si').onclick = async () => {
    $('si').disabled = true;
    try { await accion(); } catch (e) { avisar(e.message); }
  };
  $('d-ok').showModal();
}

async function funcion(body){
  const { data, error } = await sb.functions.invoke('acceso', { body });
  if (error) {
    const detalle = await error.context?.json?.().catch(() => null);
    throw new Error(detalle?.error || 'No se pudo conectar con Supabase.');
  }
  return data;
}

function mostrar(id){
  ['login', 'admin', 'vista'].forEach(s => $(s).hidden = s !== id);
  $('salir').hidden = id === 'login';
  for (const s of ['admin', 'vista']) {
    $('ver-' + s).hidden = yo?.rol !== 'maestro' || id === 'login';
    $('ver-' + s).classList.toggle('primary', s === id);
  }
}
$('ver-admin').onclick = () => mostrar('admin');
$('ver-vista').onclick = () => mostrar('vista');
$('salir').onclick = async () => { await sb.auth.signOut(); location.reload(); };

async function iniciar(){
  const { data } = await sb.auth.getSession();
  if (!data.session) return mostrar('login');
  try { yo = await funcion({ accion: 'yo' }); }
  catch (e) { await sb.auth.signOut(); return mostrar('login'); }
  await cargar();
  if (yo.rol === 'maestro') pintarUsuarios(await funcion({ accion: 'listar' }));
  mostrar(yo.rol === 'maestro' ? 'admin' : 'vista');
}

$('login').onsubmit = async e => {
  e.preventDefault(); avisar('');
  try {
    const { token } = await funcion({ accion: 'entrar', ...Object.fromEntries(new FormData(e.target)) });
    const { error } = await sb.auth.verifyOtp({ token_hash: token, type: 'email' });
    if (error) throw error;
    e.target.reset(); await iniciar();
  } catch (err) { avisar(err.message); }
};

async function cargar(){
  const { data, error } = await sb.from('vehiculos').select('*').order('placa');
  if (error) return avisar(error.message);
  const rutas = data.flatMap(v => [v.portada, v.papeles]);
  const firmadas = rutas.length ? (await sb.storage.from('vehiculos').createSignedUrls(rutas, 3600)).data : [];
  const url = Object.fromEntries(firmadas.map(f => [f.path, f.signedUrl]));
  vehiculos = data; $('lista').replaceChildren(); $('lista-admin').replaceChildren();
  for (const v of data) for (const admin of [false, true]) {
    if (admin && yo.rol !== 'maestro') continue;
    const t = crear(admin ? 'article' : 'button', 'tile'), img = crear('img', ''), info = crear('span', 'info', `${v.nombre} · ${v.tipo}`);
    img.src = url[v.portada]; img.alt = '';
    t.append(img, crear('span', 'placa', v.placa), info);
    if (admin) {
      const fila = crear('div', 'row');
      fila.append(boton('Editar datos', '', () => formVehiculo(v)), boton('Eliminar', 'danger', () =>
        confirmar(`¿Eliminar el vehículo ${v.placa}?`, async () => {
          const r = await sb.from('vehiculos').delete().eq('id', v.id);
          if (r.error) throw r.error;
          await sb.storage.from('vehiculos').remove([v.portada, v.papeles]);
          avisar('Vehículo eliminado.'); await cargar();
        })));
      t.append(fila);
    } else {
      t.dataset.buscar = `${v.placa} ${v.nombre}`.toUpperCase();
      t.onclick = () => abrirPapeles(url[v.papeles]);
    }
    $(admin ? 'lista-admin' : 'lista').append(t);
  }
}
$('buscar').oninput = e => [...$('lista').children].forEach(
  t => t.hidden = !t.dataset.buscar.includes(e.target.value.trim().toUpperCase()));

function formVehiculo(v){
  const f = $('f-veh'); f.reset(); editando = v;
  if (v) for (const c of ['nombre', 'tipo', 'placa']) f.elements[c].value = v[c];
  f.elements.papeles.required = f.elements.portada.required = !v;
  $('d-veh').showModal();
}
$('nuevo-v').onclick = () => formVehiculo(null);
$('f-veh').onsubmit = e => {
  e.preventDefault();
  const d = new FormData(e.target);
  const fila = { nombre: d.get('nombre').trim(), tipo: d.get('tipo'), placa: d.get('placa').trim().toUpperCase() };
  confirmar(`¿Subir ${fila.tipo} "${fila.nombre}", placa ${fila.placa}?`, async () => {
    const nuevas = [], viejas = [];
    for (const campo of ['portada', 'papeles']) {
      const archivo = d.get(campo);
      if (!archivo.size) continue;
      const ruta = `${crypto.randomUUID()}.${archivo.name.split('.').pop().toLowerCase()}`;
      const r = await sb.storage.from('vehiculos').upload(ruta, archivo);
      if (r.error) throw r.error;
      fila[campo] = ruta; nuevas.push(ruta);
      if (editando) viejas.push(editando[campo]);
    }
    const tabla = sb.from('vehiculos');
    const r = editando ? await tabla.update(fila).eq('id', editando.id) : await tabla.insert(fila);
    if (r.error) {
      if (nuevas.length) await sb.storage.from('vehiculos').remove(nuevas);
      throw new Error(r.error.code === '23505' ? 'Esa placa ya existe.' : r.error.message);
    }
    if (viejas.length) await sb.storage.from('vehiculos').remove(viejas);
    avisar('Vehículo guardado.'); await cargar();
  });
};

function pintarUsuarios({ usuarios }){
  $('usuarios').replaceChildren(...usuarios.map(u => {
    const d = crear('div', 'panel user'), fila = crear('div', 'row');
    d.append(crear('span', '', `${u.nombre} (${u.username}), ${u.rol}`), fila);
    fila.append(boton('Editar nombre', '', () => {
      usuarioId = u; const f = $('f-edit');
      f.elements.nombre.value = u.nombre; f.elements.username.value = u.username;
      f.elements.username.readOnly = u.username === 'Operaciones ATG';
      $('d-edit').showModal();
    }));
    fila.append(boton('Editar contraseña', '', () => { usuarioId = u; $('f-clave').reset(); $('d-clave').showModal(); }));
    if (u.id !== yo.id && u.username !== 'Operaciones ATG') fila.append(boton('Eliminar', 'danger', () =>
      confirmar(`¿Eliminar a ${u.username}?`, async () => {
        pintarUsuarios(await funcion({ accion: 'borrar', id: u.id })); avisar('Usuario eliminado.');
      })));
    return d;
  }));
}
$('nuevo-u').onclick = () => { $('f-usr').reset(); $('d-usr').showModal(); };
$('f-usr').onsubmit = e => {
  e.preventDefault();
  const datos = Object.fromEntries(new FormData(e.target));
  confirmar(`¿Agregar a ${datos.nombre} (${datos.username}) con rol ${datos.rol}?`, async () => {
    pintarUsuarios(await funcion({ accion: 'crear', ...datos })); avisar('Usuario creado.');
  });
};
$('f-edit').onsubmit = e => {
  e.preventDefault();
  const datos = Object.fromEntries(new FormData(e.target));
  confirmar(`¿Guardar ${datos.nombre} (${datos.username})?`, async () => {
    pintarUsuarios(await funcion({ accion: 'editar', id: usuarioId.id, ...datos })); avisar('Usuario actualizado.');
  });
};
$('f-clave').onsubmit = e => {
  e.preventDefault();
  const clave = e.target.elements.clave.value;
  confirmar(`¿Cambiar la contraseña de ${usuarioId.username} a ${clave}?`, async () => {
    await funcion({ accion: 'clave', id: usuarioId.id, clave }); avisar('Contraseña actualizada.');
  });
};

const lienzo = document.querySelector('.lienzo'), hoja = lienzo.querySelector('img');
let z = 1, dist = 0, toque = 0;
function zoom(n, x = lienzo.clientWidth / 2, y = lienzo.clientHeight / 2){
  n = Math.min(6, Math.max(1, n));
  const px = (lienzo.scrollLeft + x) / z, py = (lienzo.scrollTop + y) / z;
  z = n; hoja.style.width = z * 100 + '%';
  lienzo.scrollLeft = px * z - x; lienzo.scrollTop = py * z - y;
}
function abrirPapeles(src){ hoja.src = src; $('papeles').showModal(); zoom(1); lienzo.scrollTo(0, 0); }
$('mas').onclick = () => zoom(z * 1.4);
$('menos').onclick = () => zoom(z / 1.4);
const punto = (x, y) => { const r = lienzo.getBoundingClientRect(); return [x - r.left, y - r.top]; };
const separacion = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
lienzo.addEventListener('touchstart', e => { if (e.touches.length === 2) dist = separacion(e.touches); }, { passive: true });
lienzo.addEventListener('touchmove', e => {
  if (e.touches.length !== 2) return;
  e.preventDefault();
  const d = separacion(e.touches), [a, b] = e.touches;
  if (dist) zoom(z * d / dist, ...punto((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2));
  dist = d;
}, { passive: false });
lienzo.onclick = e => {
  const ahora = Date.now();
  if (ahora - toque < 300) { zoom(z > 1 ? 1 : 2.5, ...punto(e.clientX, e.clientY)); toque = 0; }
  else toque = ahora;
};
iniciar();
