import { useState, useRef, useEffect } from 'react';
import '../css/App.css';

const API_URL = 'http://localhost:3000/api';

export default function App() {
  // Estados del catálogo (ahora vienen de MySQL)
  const [catalogoCine, setCatalogoCine] = useState([]);
  const [cargando, setCargando] = useState(true);

  // Filtros y UI
  const [filtroTipo, setFiltroTipo] = useState('todas');
  const [filtroGenero, setFiltroGenero] = useState('todos');
  const [mostrarMenuGeneros, setMostrarMenuGeneros] = useState(false);
  const [textoBusqueda, setTextoBusqueda] = useState('');
  const [peliculaSeleccionada, setPeliculaSeleccionada] = useState(null);
  const [favoritos, setFavoritos] = useState([]);
  const [mostrarFavoritos, setMostrarFavoritos] = useState(false);

  // Estados de Usuario, Auth y Compras
  const [usuario, setUsuario] = useState(() => {
    const guardado = localStorage.getItem('usuario_cinespot');
    return guardado ? JSON.parse(guardado) : null;
  });
  const [token, setToken] = useState(() => localStorage.getItem('token_cinespot') || '');
  const [modoAuth, setModoAuth] = useState('login'); // 'login' | 'registro'
  const [formAuth, setFormAuth] = useState({ nombre: '', apellido: '', email: '', password: '' });
  const [errorAuth, setErrorAuth] = useState('');

  // Compras e Historial
  const [metodoPago, setMetodoPago] = useState('tarjeta_credito');
  const [mensajeCompra, setMensajeCompra] = useState('');
  const [historialCompras, setHistorialCompras] = useState([]);

  const modalRef = useRef(null);
  const authModalRef = useRef(null);
  const historialModalRef = useRef(null);

  const generosDisponibles = ['Todos', 'Ciencia ficción', 'Animación', 'Drama', 'Acción'];

  // 1. Cargar catálogo desde MySQL al iniciar
  useEffect(() => {
    fetch(`${API_URL}/catalogo`)
      .then(res => res.json())
      .then(data => {
        setCatalogoCine(data);
        setCargando(false);
      })
      .catch(err => {
        console.error('Error cargando catálogo:', err);
        setCargando(false);
      });
  }, []);

  // 2. Cargar favoritos e historial de compras del usuario si tiene sesión iniciada
  useEffect(() => {
    if (!token) {
      setFavoritos([]);
      setHistorialCompras([]);
      return;
    }

    fetch(`${API_URL}/favoritos`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => (res.ok ? res.json() : []))
      .then(ids => setFavoritos(ids))
      .catch(() => setFavoritos([]));

    fetch(`${API_URL}/compras/historial`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => (res.ok ? res.json() : []))
      .then(data => setHistorialCompras(data))
      .catch(() => setHistorialCompras([]));
  }, [token]);

  // Filtrado en cliente
  const catalogoFiltrado = catalogoCine.filter(item => {
    const coincideTipo = filtroTipo === 'todas' || item.tipo === filtroTipo;
    const coincideGenero = filtroGenero === 'todos' || item.genero.toLowerCase() === filtroGenero.toLowerCase();
    const coincideBusqueda =
      item.titulo.toLowerCase().includes(textoBusqueda.toLowerCase()) ||
      item.genero.toLowerCase().includes(textoBusqueda.toLowerCase());
    return coincideTipo && coincideGenero && coincideBusqueda;
  });

  // Manejo de Login y Registro
  const manejarSubmitAuth = async (e) => {
    e.preventDefault();
    setErrorAuth('');
    const endpoint = modoAuth === 'login' ? '/login' : '/registro';

    try {
      const res = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formAuth)
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorAuth(data.error || 'Error de autenticación');
        return;
      }

      setToken(data.token);
      setUsuario(data.usuario);
      localStorage.setItem('token_cinespot', data.token);
      localStorage.setItem('usuario_cinespot', JSON.stringify(data.usuario));
      setFormAuth({ nombre: '', apellido: '', email: '', password: '' });
      authModalRef.current?.close();
    } catch {
      setErrorAuth('No se pudo conectar con el servidor.');
    }
  };

  const cerrarSesion = () => {
    setToken('');
    setUsuario(null);
    setFavoritos([]);
    setHistorialCompras([]);
    localStorage.removeItem('token_cinespot');
    localStorage.removeItem('usuario_cinespot');
  };

  // Favoritos sincronizados con MySQL
  const toggleFavorito = async (idItem) => {
    if (!token) {
      cerrarModal();
      authModalRef.current?.showModal();
      return;
    }

    try {
      const res = await fetch(`${API_URL}/favoritos/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ id_contenido: idItem })
      });
      if (res.ok) {
        const { agregado } = await res.json();
        setFavoritos(prev => (agregado ? [...prev, idItem] : prev.filter(id => id !== idItem)));
      }
    } catch (err) {
      console.error('Error en favoritos:', err);
    }
  };

  // Compra simulada
  const realizarCompra = async () => {
    if (!token) {
      cerrarModal();
      authModalRef.current?.showModal();
      return;
    }

    setMensajeCompra('Procesando pago...');
    try {
      const res = await fetch(`${API_URL}/compras`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          id_contenido: peliculaSeleccionada.id,
          metodo_pago: metodoPago
        })
      });
      const data = await res.json();
      if (res.ok) {
        setMensajeCompra(`${data.mensaje} (Folio: ${data.referencia})`);
        const resHist = await fetch(`${API_URL}/compras/historial`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (resHist.ok) setHistorialCompras(await resHist.json());
      } else {
        setMensajeCompra(data.error || 'Error al procesar compra');
      }
    } catch {
      setMensajeCompra('Error de red al procesar el pago.');
    }
  };

  // Consultar historial de compras
  const abrirHistorial = async () => {
    if (!token) {
      authModalRef.current?.showModal();
      return;
    }
    try {
      const res = await fetch(`${API_URL}/compras/historial`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setHistorialCompras(data);
        historialModalRef.current?.showModal();
      }
    } catch (err) {
      console.error('Error al cargar historial:', err);
    }
  };

  const abrirModal = (item) => {
    setPeliculaSeleccionada(item);
    setMensajeCompra('');
    if (modalRef.current) modalRef.current.showModal();
  };

  const cerrarModal = () => {
    if (modalRef.current) modalRef.current.close();
    setPeliculaSeleccionada(null);
    setMensajeCompra('');
  };

  const seleccionarGenero = (genero) => {
    setFiltroGenero(genero === 'Todos' ? 'todos' : genero);
    setMostrarMenuGeneros(false);
  };

  const listaFavoritos = catalogoCine.filter(item => favoritos.includes(item.id));
  const esFavoritoActual = peliculaSeleccionada ? favoritos.includes(peliculaSeleccionada.id) : false;

  const yaCompradaActual = peliculaSeleccionada
    ? historialCompras.some(
        c => c.id_contenido === peliculaSeleccionada.id || c.titulo === peliculaSeleccionada.titulo
      )
    : false;

  return (
    <div>
      <header
        className="navbar"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '32px',
          padding: '16px 36px',
          flexWrap: 'wrap'
        }}
      >
        <div
          className="nav-left-group"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '28px',
            flex: '1 1 auto'
          }}
        >
          <div className="nav-brand">
            <h1>CineSpot</h1>
          </div>

          <div className="nav-search-bar">
            <i className="fa-solid fa-magnifying-glass search-icon-font" aria-label="Buscar"></i>
            <input
              type="text"
              placeholder="Buscar películas o series..."
              value={textoBusqueda}
              onChange={(e) => setTextoBusqueda(e.target.value)}
            />
          </div>
        </div>

        {/* Controles de Sesión, Historial y Favoritos con espaciado amplio */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '22px',
            marginLeft: 'auto'
          }}
        >
          {usuario ? (
            <>
              <span style={{ fontSize: '0.95rem', color: '#fff', whiteSpace: 'nowrap' }}>
                Hola, <strong>{usuario.nombre}</strong>
              </span>
              <button className="filter-btn" onClick={abrirHistorial} title="Mis Compras">
                <i className="fa-solid fa-receipt" style={{ marginRight: '8px' }}></i> Mis Compras
              </button>
              <button className="filter-btn" onClick={cerrarSesion} title="Cerrar sesión">
                Salir
              </button>
            </>
          ) : (
            <button
              className="filter-btn active"
              onClick={() => { setErrorAuth(''); authModalRef.current?.showModal(); }}
            >
              <i className="fa-solid fa-user" style={{ marginRight: '8px' }}></i> Iniciar Sesión
            </button>
          )}

          <div
            className="nav-icon"
            onClick={() => setMostrarFavoritos(!mostrarFavoritos)}
            style={{ position: 'relative', cursor: 'pointer', marginLeft: '6px' }}
          >
            <i className={`fa-solid fa-star icon-estrellita ${favoritos.length > 0 ? 'activo' : ''}`} aria-label="Favoritos"></i>
            {favoritos.length > 0 && <span className="badge-contador">{favoritos.length}</span>}
          </div>
        </div>
      </header>

      {/* Dropdown Favoritos */}
      {mostrarFavoritos && (
        <div className="dropdown-favoritos">
          <div className="dropdown-header">
            <h3>
              <i className="fa-solid fa-star" style={{ color: '#D7B9FF', marginRight: '8px' }}></i>
              Mis Favoritos
            </h3>
            <button className="btn-cerrar-dropdown" onClick={() => setMostrarFavoritos(false)}>
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>
          <div className="dropdown-body">
            {!usuario ? (
              <p className="vacio-texto">Inicia sesión para guardar y ver tus favoritos.</p>
            ) : listaFavoritos.length === 0 ? (
              <p className="vacio-texto">No hay películas o series marcadas como favoritas todavía.</p>
            ) : (
              listaFavoritos.map(fav => (
                <div key={fav.id} className="fav-item" onClick={() => { abrirModal(fav); setMostrarFavoritos(false); }}>
                  <img src={fav.imagen} alt={fav.titulo} />
                  <div className="fav-info">
                    <h4>{fav.titulo}</h4>
                    <span>{fav.genero}</span>
                  </div>
                  <button
                    className="btn-quitar-fav"
                    onClick={(e) => { e.stopPropagation(); toggleFavorito(fav.id); }}
                    title="Eliminar de favoritos"
                  >
                    <i className="fa-solid fa-trash-can"></i>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <main className="main-container">
        <section className="filters-section">
          <button className={`filter-btn ${filtroTipo === 'todas' ? 'active' : ''}`} onClick={() => setFiltroTipo('todas')}>
            Todas
          </button>
          <button className={`filter-btn ${filtroTipo === 'pelicula' ? 'active' : ''}`} onClick={() => setFiltroTipo('pelicula')}>
            Películas
          </button>
          <button className={`filter-btn ${filtroTipo === 'serie' ? 'active' : ''}`} onClick={() => setFiltroTipo('serie')}>
            Series
          </button>
          <div className="filter-divider"></div>

          <div className="genre-dropdown-wrapper">
            <button
              className={`filter-btn genre-trigger ${filtroGenero !== 'todos' ? 'active' : ''}`}
              onClick={() => setMostrarMenuGeneros(!mostrarMenuGeneros)}
            >
              <i className="fa-solid fa-filter" style={{ marginRight: '8px', fontSize: '0.85rem' }}></i>
              {filtroGenero === 'todos' ? 'Géneros' : filtroGenero}
              <i className={`fa-solid fa-chevron-${mostrarMenuGeneros ? 'up' : 'down'}`} style={{ marginLeft: '10px', fontSize: '0.8rem' }}></i>
            </button>

            {mostrarMenuGeneros && (
              <div className="genre-dropdown-menu">
                {generosDisponibles.map((genero) => {
                  const esSeleccionado =
                    (genero === 'Todos' && filtroGenero === 'todos') ||
                    genero.toLowerCase() === filtroGenero.toLowerCase();
                  return (
                    <button
                      key={genero}
                      className={`genre-option ${esSeleccionado ? 'selected' : ''}`}
                      onClick={() => seleccionarGenero(genero)}
                    >
                      <span>{genero}</span>
                      {esSeleccionado && <i className="fa-solid fa-check"></i>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section className="catalog-grid">
          {cargando ? (
            <p style={{ color: 'var(--text-muted)', gridColumn: '1/-1' }}>Cargando catálogo desde MySQL...</p>
          ) : catalogoFiltrado.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', gridColumn: '1/-1' }}>No se encontraron resultados.</p>
          ) : (
            catalogoFiltrado.map(item => {
              const esFavTarjeta = favoritos.includes(item.id);
              return (
                <article key={item.id} className="movie-card" onClick={() => abrirModal(item)}>
                  <div className="card-image-container" style={{ position: 'relative' }}>
                    <img src={item.imagen} alt={item.titulo} />

                    {/* Botón directo de favoritos en la tarjeta */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavorito(item.id);
                      }}
                      title={esFavTarjeta ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                      style={{
                        position: 'absolute',
                        top: '10px',
                        left: '10px',
                        zIndex: 2,
                        width: '34px',
                        height: '34px',
                        borderRadius: '50%',
                        border: '1px solid rgba(215, 185, 255, 0.45)',
                        background: 'rgba(20, 16, 36, 0.78)',
                        color: esFavTarjeta ? '#a874e6' : '#D7B9FF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        fontSize: '0.95rem',
                        transition: 'transform 0.15s ease'
                      }}
                    >
                      <i className={esFavTarjeta ? 'fa-solid fa-star' : 'fa-regular fa-star'}></i>
                    </button>

                    <div className="card-overlay">
                      <span className={`card-badge ${item.tipo}`}>
                        {item.tipo === 'pelicula' ? 'Película' : 'Serie'}
                      </span>
                    </div>
                  </div>
                  <div className="card-info">
                    <h3 className="card-title">{item.titulo}</h3>
                    <p className="card-genre">{item.genero} • ${item.precio} MXN</p>
                  </div>
                </article>
              );
            })
          )}
        </section>
      </main>

      {/* MODAL DETALLES Y COMPRA */}
      <dialog ref={modalRef} className="modal-pelicula" onClick={(e) => { if (e.target === modalRef.current) cerrarModal(); }}>
        {peliculaSeleccionada && (
          <div className="modal-contenedor-horizontal">
            <div className="modal-imagen-container">
              <img src={peliculaSeleccionada.imagen} alt={peliculaSeleccionada.titulo} />
            </div>

            <div className="modal-detalles">
              <div className="modal-top-row">
                <span className="modal-badge-tipo">
                  {peliculaSeleccionada.tipo === 'pelicula' ? 'Película' : 'Serie'}
                </span>

                <div className="modal-acciones-derecha">
                  <button
                    className={`btn-modal-estrella ${esFavoritoActual ? 'activo' : ''}`}
                    onClick={() => toggleFavorito(peliculaSeleccionada.id)}
                    title={esFavoritoActual ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                  >
                    <i className="fa-solid fa-star"></i>
                  </button>
                  <button className="btn-cerrar" onClick={cerrarModal}>×</button>
                </div>
              </div>

              <div className="modal-header-content">
                <h2>{peliculaSeleccionada.titulo}</h2>
              </div>

              <div className="modal-info-grupo">
                <p><strong>Género:</strong> {peliculaSeleccionada.genero}</p>
                <p><strong>Año:</strong> {peliculaSeleccionada.anio}</p>
                <p><strong>{peliculaSeleccionada.tipo === 'pelicula' ? 'Duración:' : 'Temporadas:'}</strong> {peliculaSeleccionada.duracion}</p>
                <p><strong>Precio:</strong> ${peliculaSeleccionada.precio} MXN</p>
                <p><strong>Sinopsis:</strong> {peliculaSeleccionada.sinopsis}</p>
              </div>

              {/* Zona de Compra Simulada */}
              <div style={{ marginTop: '15px', paddingTop: '15px', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                {yaCompradaActual ? (
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 16px',
                      borderRadius: '20px',
                      background: 'rgba(166, 227, 161, 0.15)',
                      color: '#a6e3a1',
                      fontWeight: 'bold'
                    }}
                  >
                    <i className="fa-solid fa-circle-check"></i>
                    <span>Título ya adquirido</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <select
                      value={metodoPago}
                      onChange={(e) => setMetodoPago(e.target.value)}
                      style={{ padding: '8px 12px', borderRadius: '8px', background: '#1e1e2e', color: '#fff', border: '1px solid #444' }}
                    >
                      <option value="tarjeta_credito">Tarjeta de Crédito</option>
                      <option value="tarjeta_debito">Tarjeta de Débito</option>
                      <option value="paypal">PayPal</option>
                      <option value="transferencia">Transferencia</option>
                    </select>

                    <button className="filter-btn active" onClick={realizarCompra}>
                      <i className="fa-solid fa-cart-shopping" style={{ marginRight: '8px' }}></i>
                      Comprar (${peliculaSeleccionada.precio})
                    </button>
                  </div>
                )}

                {mensajeCompra && (
                  <p style={{ marginTop: '10px', color: '#a6e3a1', fontSize: '0.9rem' }}>
                    {mensajeCompra}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </dialog>

      {/* MODAL LOGIN / REGISTRO */}
      <dialog ref={authModalRef} className="modal-pelicula" style={{ maxWidth: '420px', padding: '25px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
          <h2>{modoAuth === 'login' ? 'Iniciar Sesión' : 'Crear Cuenta'}</h2>
          <button className="btn-cerrar" onClick={() => authModalRef.current?.close()}>×</button>
        </div>

        <form onSubmit={manejarSubmitAuth} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {modoAuth === 'registro' && (
            <>
              <input
                type="text"
                placeholder="Nombre"
                required
                value={formAuth.nombre}
                onChange={(e) => setFormAuth({ ...formAuth, nombre: e.target.value })}
                style={{ padding: '10px', borderRadius: '8px', border: '1px solid #444', background: '#1e1e2e', color: '#fff' }}
              />
              <input
                type="text"
                placeholder="Apellido"
                required
                value={formAuth.apellido}
                onChange={(e) => setFormAuth({ ...formAuth, apellido: e.target.value })}
                style={{ padding: '10px', borderRadius: '8px', border: '1px solid #444', background: '#1e1e2e', color: '#fff' }}
              />
            </>
          )}
          <input
            type="email"
            placeholder="Correo electrónico"
            required
            value={formAuth.email}
            onChange={(e) => setFormAuth({ ...formAuth, email: e.target.value })}
            style={{ padding: '10px', borderRadius: '8px', border: '1px solid #444', background: '#1e1e2e', color: '#fff' }}
          />
          <input
            type="password"
            placeholder="Contraseña"
            required
            value={formAuth.password}
            onChange={(e) => setFormAuth({ ...formAuth, password: e.target.value })}
            style={{ padding: '10px', borderRadius: '8px', border: '1px solid #444', background: '#1e1e2e', color: '#fff' }}
          />

          {errorAuth && <p style={{ color: '#f38ba8', fontSize: '0.85rem' }}>{errorAuth}</p>}

          <button type="submit" className="filter-btn active" style={{ width: '100%', marginTop: '5px' }}>
            {modoAuth === 'login' ? 'Entrar' : 'Registrarme'}
          </button>
        </form>

        <p style={{ marginTop: '15px', fontSize: '0.85rem', textAlign: 'center', color: '#ccc' }}>
          {modoAuth === 'login' ? '¿No tienes cuenta?' : '¿Ya tienes cuenta?'}{' '}
          <button
            type="button"
            onClick={() => { setModoAuth(modoAuth === 'login' ? 'registro' : 'login'); setErrorAuth(''); }}
            style={{ background: 'none', border: 'none', color: '#D7B9FF', cursor: 'pointer', textDecoration: 'underline' }}
          >
            {modoAuth === 'login' ? 'Regístrate aquí' : 'Inicia sesión'}
          </button>
        </p>
      </dialog>

      {/* MODAL HISTORIAL DE COMPRAS */}
      <dialog ref={historialModalRef} className="modal-pelicula" style={{ maxWidth: '600px', padding: '25px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
          <h2>Historial de Compras</h2>
          <button className="btn-cerrar" onClick={() => historialModalRef.current?.close()}>×</button>
        </div>

        {historialCompras.length === 0 ? (
          <p style={{ color: '#aaa' }}>Aún no has realizado ninguna compra en CineSpot.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '400px', overflowY: 'auto' }}>
            {historialCompras.map(compra => (
              <div key={compra.id_compra} style={{ display: 'flex', gap: '12px', background: 'rgba(255,255,255,0.05)', padding: '10px', borderRadius: '10px', alignItems: 'center' }}>
                <img src={compra.imagen} alt={compra.titulo} style={{ width: '50px', height: '70px', objectFit: 'cover', borderRadius: '6px' }} />
                <div style={{ flex: 1 }}>
                  <h4 style={{ margin: 0 }}>{compra.titulo}</h4>
                  <small style={{ color: '#ccc' }}>
                    {new Date(compra.fecha_compra).toLocaleDateString()} • Pago: {compra.metodo_pago}
                  </small>
                  <div style={{ fontSize: '0.75rem', color: '#888' }}>Folio: {compra.referencia_transaccion}</div>
                </div>
                <strong style={{ color: '#D7B9FF' }}>${compra.total} MXN</strong>
              </div>
            ))}
          </div>
        )}
      </dialog>
    </div>
  );
}