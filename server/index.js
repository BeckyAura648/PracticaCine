import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from './db.js';

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'cinespot_clave_secreta_2026';

app.use(cors());
app.use(express.json());

// Middleware para proteger rutas privadas
function verificarToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Acceso denegado. Inicia sesión.' });

  jwt.verify(token, JWT_SECRET, (err, usuario) => {
    if (err) return res.status(403).json({ error: 'Sesión inválida o expirada.' });
    req.usuario = usuario;
    next();
  });
}

// ==========================================
// 1. AUTENTICACIÓN (REGISTRO Y LOGIN)
// ==========================================
app.post('/api/registro', async (req, res) => {
  const { nombre, apellido, email, password } = req.body;
  if (!nombre || !apellido || !email || !password) {
    return res.status(400).json({ error: 'Todos los campos son obligatorios.' });
  }

  try {
    const password_hash = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      'INSERT INTO usuarios (nombre, apellido, email, password_hash) VALUES (?, ?, ?, ?)',
      [nombre.trim(), apellido.trim(), email.trim().toLowerCase(), password_hash]
    );

    const token = jwt.sign({ id_usuario: result.insertId, email, nombre }, JWT_SECRET, { expiresIn: '4h' });
    res.status(201).json({
      mensaje: 'Usuario registrado exitosamente',
      token,
      usuario: { id: result.insertId, nombre, email }
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'El correo ya está registrado.' });
    }
    res.status(500).json({ error: 'Error al registrar usuario.' });
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Ingresa correo y contraseña.' });
  }

  try {
    const [rows] = await pool.query('SELECT * FROM usuarios WHERE email = ? AND activo = 1', [email.trim().toLowerCase()]);
    if (rows.length === 0) return res.status(401).json({ error: 'Credenciales incorrectas.' });

    const usuario = rows[0];
    const passwordValida = await bcrypt.compare(password, usuario.password_hash);
    if (!passwordValida) return res.status(401).json({ error: 'Credenciales incorrectas.' });

    const token = jwt.sign(
      { id_usuario: usuario.id_usuario, email: usuario.email, nombre: usuario.nombre },
      JWT_SECRET,
      { expiresIn: '4h' }
    );

    res.json({
      token,
      usuario: { id: usuario.id_usuario, nombre: usuario.nombre, email: usuario.email }
    });
  } catch (error) {
    res.status(500).json({ error: 'Error al iniciar sesión.' });
  }
});

// ==========================================
// 2. CATÁLOGO DE PELÍCULAS Y SERIES
// ==========================================
app.get('/api/catalogo', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        c.id_contenido AS id,
        c.titulo,
        g.nombre AS genero,
        c.tipo,
        c.anio_lanzamiento AS anio,
        c.duracion,
        c.precio,
        c.url_portada AS imagen,
        c.sinopsis
      FROM contenidos c
      INNER JOIN generos g ON c.id_genero = g.id_genero
      ORDER BY c.id_contenido ASC
    `);
    res.json(rows);
  } catch (error) {
    console.error('DETALLE DEL ERROR MYSQL:', error);
    res.status(500).json({ error: 'Error al obtener el catálogo.' });
  }
});

// ==========================================
// 3. FAVORITOS PERSISTENTES POR USUARIO
// ==========================================
app.get('/api/favoritos', verificarToken, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id_contenido FROM favoritos WHERE id_usuario = ?',
      [req.usuario.id_usuario]
    );
    res.json(rows.map(r => r.id_contenido));
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener favoritos.' });
  }
});

app.post('/api/favoritos/toggle', verificarToken, async (req, res) => {
  const { id_contenido } = req.body;
  const id_usuario = req.usuario.id_usuario;

  try {
    const [existe] = await pool.query(
      'SELECT 1 FROM favoritos WHERE id_usuario = ? AND id_contenido = ?',
      [id_usuario, id_contenido]
    );

    if (existe.length > 0) {
      await pool.query('DELETE FROM favoritos WHERE id_usuario = ? AND id_contenido = ?', [id_usuario, id_contenido]);
      res.json({ agregado: false });
    } else {
      await pool.query('INSERT INTO favoritos (id_usuario, id_contenido) VALUES (?, ?)', [id_usuario, id_contenido]);
      res.json({ agregado: true });
    }
  } catch (error) {
    res.status(500).json({ error: 'Error al actualizar favoritos.' });
  }
});

// ==========================================
// 4. COMPRA SIMULADA E HISTORIAL DE COMPRAS
// ==========================================
app.post('/api/compras', verificarToken, async (req, res) => {
  const { id_contenido, metodo_pago } = req.body;
  const id_usuario = req.usuario.id_usuario;

  if (!id_contenido || !metodo_pago) {
    return res.status(400).json({ error: 'Faltan datos para procesar la compra.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Verificar si el usuario ya compró este título anteriormente
    const [yaComprada] = await conn.query(`
      SELECT 1 
      FROM compras c
      INNER JOIN detalle_compras dc ON c.id_compra = dc.id_compra
      WHERE c.id_usuario = ? AND dc.id_contenido = ? AND c.estado = 'completada'
      LIMIT 1
    `, [id_usuario, id_contenido]);

    if (yaComprada.length > 0) {
      await conn.rollback();
      return res.status(409).json({ error: 'Ya has adquirido este título anteriormente.' });
    }

    // Obtener precio real desde la BD
    const [prod] = await conn.query('SELECT precio, titulo FROM contenidos WHERE id_contenido = ?', [id_contenido]);
    if (prod.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Contenido no encontrado.' });
    }

    const precio = prod[0].precio;

    // 1. Insertar encabezado en compras
    const [compraRes] = await conn.query(
      'INSERT INTO compras (id_usuario, total, estado) VALUES (?, ?, ?)',
      [id_usuario, precio, 'completada']
    );
    const id_compra = compraRes.insertId;

    // 2. Insertar detalle_compras
    await conn.query(
      'INSERT INTO detalle_compras (id_compra, id_contenido, precio_unitario) VALUES (?, ?, ?)',
      [id_compra, id_contenido, precio]
    );

    // 3. Registrar pago simulado
    const referencia = `SIM-${Date.now()}-${id_compra}`;
    await conn.query(
      'INSERT INTO pagos (id_compra, metodo_pago, monto, moneda, estado_pago, referencia_transaccion) VALUES (?, ?, ?, ?, ?, ?)',
      [id_compra, metodo_pago, precio, 'MXN', 'aprobado', referencia]
    );

    await conn.commit();
    res.status(201).json({
      mensaje: `¡Compra exitosa de "${prod[0].titulo}"!`,
      referencia
    });
  } catch (error) {
    await conn.rollback();
    res.status(500).json({ error: 'Error al procesar el pago.' });
  } finally {
    conn.release();
  }
});

app.get('/api/compras/historial', verificarToken, async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        co.id_compra,
        co.fecha_compra,
        co.total,
        dc.id_contenido,
        c.titulo,
        c.tipo,
        c.url_portada AS imagen,
        p.metodo_pago,
        p.referencia_transaccion
      FROM compras co
      INNER JOIN detalle_compras dc ON co.id_compra = dc.id_compra
      INNER JOIN contenidos c ON dc.id_contenido = c.id_contenido
      INNER JOIN pagos p ON co.id_compra = p.id_compra
      WHERE co.id_usuario = ?
      ORDER BY co.fecha_compra DESC
    `, [req.usuario.id_usuario]);

    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: 'Error al obtener historial de compras.' });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor CineSpot corriendo en http://localhost:${PORT}`);
});