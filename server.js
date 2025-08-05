require("dotenv").config();

const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");

const multer = require("multer");
const path = require("path");
const fs = require("fs");

// Inisialisasi aplikasi Express
const app = express();
// const PORT = process.env.PORT || 5000;

// --- Middleware ---
app.use(
  cors({
    origin: "http://localhost:5173",
    methods: "GET,HEAD,PUT,PATCH,POST,DELETE",
    credentials: true,
  })
);
app.use(express.json());

// --- kKonfigurasi Multer ---

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync("./uploads")) {
      fs.mkdirSync("./uploads");
    }
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => {
    cb(
      null,
      file.fieldname + "-" + Date.now() + path.extname(file.originalname)
    );
  },
});

const upload = multer({ storage: storage });

// --- Konfigurasi Koneksi Database MySQL ---
const db = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "portofolio",
  port: process.env.DB_PORT,
  multipleStatements: true,
});

// Coba koneksi ke database saat server dimulai
async function initializeDatabase() {
  let connection; // Deklarasikan di sini agar bisa diakses di blok finally

  try {
    // 1. Uji koneksi ke database pool
    connection = await db.getConnection(); // Dapatkan koneksi dari pool
    console.log("Terhubung ke database MySQL!");
    const createTableUsers = `
       			CREATE TABLE IF NOT EXISTS users (
            		id INT AUTO_INCREMENT PRIMARY KEY,
                    password  VARCHAR(255) NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        		);
    		`;

    const createTableProjects = `
    CREATE TABLE IF NOT EXISTS projects (
      id INT AUTO_INCREMENT PRIMARY KEY,
      nama VARCHAR(255) NOT NULL,
      detail TEXT,
      link_github VARCHAR(255),
      live_demo_link VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`;

    const createTableTools = `
    CREATE TABLE IF NOT EXISTS tools (
      id INT AUTO_INCREMENT PRIMARY KEY,
      nama VARCHAR(255) NOT NULL,
      keahlian INT NOT NULL CHECK (keahlian >= 0 AND keahlian <= 100),
      gambar VARCHAR(255) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`;

    const createTableJenisSkill = `
    CREATE TABLE IF NOT EXISTS jenis_skill (
      id INT AUTO_INCREMENT PRIMARY KEY,
      nama VARCHAR(255) NOT NULL UNIQUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`;

    const createTableProjectsTools = `
    CREATE TABLE IF NOT EXISTS projects_tools (
      id INT AUTO_INCREMENT PRIMARY KEY,
      projects_id INT NOT NULL,
      tools_id INT NOT NULL,
      FOREIGN KEY (projects_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (tools_id) REFERENCES tools(id) ON DELETE CASCADE,
      UNIQUE (projects_id, tools_id)
    );`;

    const createTableProjectsGambar = `
    CREATE TABLE IF NOT EXISTS projects_gambar (
      id INT AUTO_INCREMENT PRIMARY KEY,
      projects_id INT NOT NULL,
      gambar VARCHAR(255) NOT NULL,
      FOREIGN KEY (projects_id) REFERENCES projects(id) ON DELETE CASCADE
    );`;

    const createTableJenisSkillTools = `
    CREATE TABLE IF NOT EXISTS jenis_skill_tools (
      id INT AUTO_INCREMENT PRIMARY KEY,
      jenis_skill_id INT NOT NULL,
      tools_id INT NOT NULL,
      FOREIGN KEY (jenis_skill_id) REFERENCES jenis_skill(id) ON DELETE CASCADE,
      FOREIGN KEY (tools_id) REFERENCES tools(id) ON DELETE CASCADE,
      UNIQUE (jenis_skill_id, tools_id)
    );`;

    // Gabungkan semua query dalam urutan yang benar
    const allCreateTablesQuery = `
    ${createTableUsers}
    ${createTableProjects}
    ${createTableTools}
    ${createTableJenisSkill}
    ${createTableProjectsTools}
    ${createTableProjectsGambar}
    ${createTableJenisSkillTools}
  `;

    // Eksekusi semua query pembuatan tabel
    await connection.query(allCreateTablesQuery); // <-- Gunakan connection.query untuk multiple statements
    console.log("Tabel siap (atau sudah ada).");

    // 4. Periksa dan inisialisasi user admin
    const [userCheckResults] = await connection.execute(
      "SELECT COUNT(*) AS count FROM users"
    );
    const userCount = userCheckResults[0].count;

    if (userCount === 0) {
      const password = process.env.PASSWORD; // Password yang ingin kamu set
      const saltRounds = 10;
      const hashedPassword = await bcrypt.hash(password, saltRounds); // Menggunakan async/await untuk bcrypt

      const insertUserSql = "INSERT INTO users (password) VALUES (?)";
      await connection.execute(insertUserSql, [hashedPassword]);
      console.log("Password admin berhasil diinisialisasi.");
    } else {
      console.log(
        "Password admin sudah ada di database, tidak perlu inisialisasi ulang."
      );
    }

    // 5. Masukkan data awal jenis skill
    const insertInitialData = `
        INSERT IGNORE INTO jenis_skill (nama) VALUES
        ('FRONT END'),
        ('BACKEND'),
        ('DATABASE'),
        ('Development Tools & Software');
    `;
    await connection.query(insertInitialData); // Gunakan connection.query
    console.log("Data awal berhasil dimasukkan (jika belum ada).");
  } catch (error) {
    console.error("Gagal menginisialisasi database:", error);
    // Hentikan aplikasi jika gagal inisialisasi DB (opsional)
    process.exit(1);
  } finally {
    // Pastikan koneksi dilepaskan kembali ke pool
    if (connection) {
      connection.release();
    }
  }
}

app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.post("/api/login", async (req, res) => {
  // Tandai fungsi sebagai 'async'
  const { password } = req.body;

  if (!password) {
    return res.status(400).json({ message: "Password diperlukan." });
  }

  try {
    // Gunakan db.execute() untuk query yang aman dengan parameter
    const sql = "SELECT password FROM users LIMIT 1";
    const [results] = await db.execute(sql); // db.execute() mengembalikan array [rows, fields]

    if (results.length === 0) {
      return res
        .status(401)
        .json({ message: "Tidak ada user admin yang terdaftar." });
    }

    const hashedPassword = results[0].password;

    // bcrypt.compare juga bisa digunakan dengan async/await
    const isMatch = await bcrypt.compare(password, hashedPassword);

    if (isMatch) {
      // Jika password cocok
      return res.status(200).json({ message: "Login berhasil!" });
    } else {
      // Jika password tidak cocok
      return res.status(401).json({ message: "Password salah." });
    }
  } catch (error) {
    console.error("Error saat proses login:", error); // Pesan error lebih umum
    return res
      .status(500)
      .json({ message: "Terjadi kesalahan server internal." }); // Pesan error umum untuk klien
  }
});

app.post("/api/tools", upload.single("gambar"), async (req, res) => {
  // Extract data from the request body and the uploaded file
  const { jenis_skill_id, nama, keahlian } = req.body;
  // Get the path of the uploaded image; it will be null if no file was uploaded
  const gambar = req.file ? `/uploads/${req.file.filename}` : null; // IMPORTANT: Use a specific folder for tool images

  // --- Input Validation (Backend) ---
  // It's crucial to validate all incoming data
  // Check if all required fields are present and not empty
  if (
    !jenis_skill_id ||
    !nama ||
    keahlian === undefined ||
    keahlian === null ||
    !gambar
  ) {
    // If validation fails, delete the uploaded file to prevent clutter
    if (req.file && req.file.path) {
      fs.unlink(req.file.path, (err) => {
        if (err)
          console.error(
            `Failed to delete temporary file: ${req.file.path}`,
            err
          );
      });
    }
    return res.status(400).json({
      message:
        "Semua field (Jenis Keahlian, Nama, Keahlian, Gambar) harus diisi.",
    });
  }

  // Validate the 'keahlian' (skill level) value
  const parsedKeahlian = parseInt(keahlian);
  if (isNaN(parsedKeahlian) || parsedKeahlian < 0 || parsedKeahlian > 100) {
    // If validation fails, delete the uploaded file
    if (req.file && req.file.path) {
      fs.unlink(req.file.path, (err) => {
        if (err)
          console.error(
            `Failed to delete temporary file: ${req.file.path}`,
            err
          );
      });
    }
    return res
      .status(400)
      .json({ message: "Nilai keahlian harus antara 0 dan 100." });
  }

  let connection; // Declare 'connection' here so it's accessible in 'finally' block

  try {
    // 1. Get a connection from the database pool
    connection = await db.getConnection();
    // 2. Begin a database transaction
    await connection.beginTransaction();

    // 3. Insert the tool data into the 'tools' table
    const insertToolSql =
      "INSERT INTO tools (nama, keahlian, gambar) VALUES (?, ?, ?)";
    const [toolResult] = await connection.execute(insertToolSql, [
      nama,
      parsedKeahlian,
      gambar,
    ]);
    const newToolId = toolResult.insertId; // Get the ID of the newly inserted tool

    // 4. Insert the relationship between the tool and its skill type into 'jenis_skill_tools'
    const insertJenisSkillToolSql =
      "INSERT INTO jenis_skill_tools (jenis_skill_id, tools_id) VALUES (?, ?)";
    await connection.execute(insertJenisSkillToolSql, [
      jenis_skill_id,
      newToolId,
    ]);

    // 5. If all operations are successful, commit the transaction
    await connection.commit();

    // 6. Send a success response
    res
      .status(201)
      .json({ message: "Tool berhasil ditambahkan!", toolId: newToolId });
  } catch (error) {
    // If any error occurs, roll back the transaction
    if (connection) {
      await connection.rollback();
    }
    console.error("Error menambahkan tool:", error);

    // Delete the uploaded file if a database error occurred
    if (req.file && req.file.path) {
      fs.unlink(req.file.path, (err) => {
        if (err) console.error(`Gagal menghapus file: ${req.file.path}`, err);
      });
    }
    // Send an error response
    res.status(500).json({ message: "Gagal menambahkan tool." });
  } finally {
    // Ensure the connection is released back to the pool, whether successful or not
    if (connection) {
      connection.release();
    }
  }
});

app.get("/api/tools", async (req, res) => {
  // Tandai fungsi sebagai 'async'
  let connection; // Deklarasikan 'connection' di luar try untuk akses di finally

  try {
    // Dapatkan koneksi dari pool
    connection = await db.getConnection();

    const sql = `
      SELECT
          t.id,
          t.nama,
          t.keahlian,
          t.gambar,
          GROUP_CONCAT(js.nama ORDER BY js.nama ASC SEPARATOR ', ') AS jenis_skill_nama
      FROM
          tools t
      LEFT JOIN
          jenis_skill_tools jst ON t.id = jst.tools_id
      LEFT JOIN
          jenis_skill js ON jst.jenis_skill_id = js.id
      GROUP BY
          t.id
      ORDER BY
          t.nama ASC;
    `;

    // Jalankan query menggunakan connection.execute atau connection.query
    // Untuk query SELECT tanpa parameter, connection.query() juga bisa digunakan.
    // Jika ada parameter dinamis, connection.execute() lebih disarankan.
    const [results] = await connection.execute(sql); // Atau `await connection.query(sql);`

    if (results.length === 0) {
      return res.status(404).json({ message: "Data tools tidak ditemukan." }); // Ubah error ke message
    }

    res.status(200).json({
      message: "Data tools berhasil diambil.",
      data: results,
    });
  } catch (error) {
    console.error("Error mengambil data tools:", error); // Perbaiki pesan error
    return res
      .status(500)
      .json({ message: "Terjadi kesalahan server saat mengambil data tools." }); // Pesan error umum
  } finally {
    // Pastikan koneksi dilepaskan kembali ke pool
    if (connection) {
      connection.release();
    }
  }
});

app.get("/api/editTools/:id", async (req, res) => {
  // Make the function async
  const toolId = req.params.id;

  // Input validation for the ID from the URL parameter
  if (isNaN(toolId) || parseInt(toolId) <= 0) {
    return res.status(400).json({ message: "ID tools tidak valid." });
  }

  let connection; // Declare connection for use in try/finally

  try {
    // Get a connection from the pool
    connection = await db.getConnection();

    const sql = `
      SELECT
          t.id,
          t.nama,
          t.keahlian,
          t.gambar,
          js.id AS jenis_skill_id,
          js.nama AS jenis_skill_nama
      FROM
          tools t
      LEFT JOIN
          jenis_skill_tools jst ON t.id = jst.tools_id
      LEFT JOIN
          jenis_skill js ON jst.jenis_skill_id = js.id
      WHERE
          t.id = ?
      GROUP BY
          t.id
    `;

    // Execute the query. Use execute() because it handles parameters securely.
    const [results] = await connection.execute(sql, [toolId]);

    if (results.length === 0) {
      return res.status(404).json({ message: "Tools tidak ditemukan." }); // Change 'error' to 'message' for consistency
    }

    res.status(200).json({
      message: "Data tools berhasil diambil.",
      data: results[0], // Assuming you only expect one result for a specific ID
    });
  } catch (error) {
    console.error("Error mengambil data tools by ID:", error); // More specific error message
    return res
      .status(500)
      .json({ message: "Terjadi kesalahan server saat mengambil data tools." });
  } finally {
    // Ensure the connection is released back to the pool
    if (connection) {
      connection.release();
    }
  }
});

// Pastikan 'fs' dan 'path' diimpor di bagian atas file Anda

app.put("/api/tools/:id", upload.single("gambar"), async (req, res) => {
  const toolId = req.params.id;
  const { jenis_skill_id, nama, keahlian } = req.body;
  // Perhatikan: Gunakan folder yang sama dengan saat POST tool
  const newGambarPath = req.file ? `/uploads/${req.file.filename}` : null;

  // --- 1. Validasi Input dari Request ---
  if (isNaN(toolId) || parseInt(toolId) <= 0) {
    // Hapus file baru jika ID tidak valid
    if (newGambarPath) {
      fs.unlink(path.join(__dirname, "..", newGambarPath), (err) => {
        // Perhatikan path.join
        if (err)
          console.error(
            `Failed to delete temporary file for invalid ID: ${newGambarPath}`,
            err
          );
      });
    }
    return res.status(400).json({ message: "ID tools tidak valid." });
  }

  // Validasi nilai keahlian (penting karena ini update)
  const parsedKeahlian = parseInt(keahlian);
  if (isNaN(parsedKeahlian) || parsedKeahlian < 0 || parsedKeahlian > 100) {
    // Hapus file baru jika keahlian tidak valid
    if (newGambarPath) {
      fs.unlink(path.join(__dirname, "..", newGambarPath), (err) => {
        // Perhatikan path.join
        if (err)
          console.error(
            `Failed to delete temporary file for invalid keahlian: ${newGambarPath}`,
            err
          );
      });
    }
    return res
      .status(400)
      .json({ message: "Nilai keahlian harus antara 0 dan 100." });
  }

  // Validasi bidang lainnya yang wajib ada dalam update (jika diperlukan)
  if (!nama || jenis_skill_id === undefined || jenis_skill_id === null) {
    if (newGambarPath) {
      fs.unlink(path.join(__dirname, "..", newGambarPath), (err) => {
        if (err)
          console.error(
            `Failed to delete temporary file for missing fields: ${newGambarPath}`,
            err
          );
      });
    }
    return res
      .status(400)
      .json({ message: "Nama dan Jenis Keahlian tidak boleh kosong." });
  }

  let connection; // Deklarasikan di sini untuk akses di finally
  let oldImagePath = null; // Inisialisasi untuk menyimpan path gambar lama

  try {
    // 2. Dapatkan koneksi dari pool dan mulai transaksi
    connection = await db.getConnection();
    await connection.beginTransaction();

    // 3. Ambil path gambar lama dari database (jika ada)
    const [oldImageResults] = await connection.execute(
      `SELECT gambar FROM tools WHERE id = ?`,
      [toolId]
    );

    if (oldImageResults.length > 0 && oldImageResults[0].gambar) {
      oldImagePath = oldImageResults[0].gambar;
    }

    // 4. Bangun query UPDATE untuk tabel 'tools' secara dinamis
    let updateToolFields = [];
    let updateToolParams = [];

    // Hanya tambahkan 'gambar' ke UPDATE jika ada gambar baru diupload
    if (newGambarPath) {
      updateToolFields.push("gambar = ?");
      updateToolParams.push(newGambarPath);
    }
    updateToolFields.push("nama = ?");
    updateToolParams.push(nama);
    updateToolFields.push("keahlian = ?");
    updateToolParams.push(parsedKeahlian); // Gunakan nilai yang sudah di-parse

    // Tambahkan ID tool sebagai parameter terakhir untuk klausa WHERE
    updateToolParams.push(toolId);

    const updateToolSql = `UPDATE tools SET ${updateToolFields.join(
      ", "
    )} WHERE id = ?`;

    const [updateToolResult] = await connection.execute(
      updateToolSql,
      updateToolParams
    );

    // Periksa apakah tool ditemukan dan diupdate
    if (updateToolResult.affectedRows === 0) {
      await connection.rollback(); // Rollback karena tool tidak ditemukan/diupdate
      // Hapus gambar baru jika tool tidak ditemukan
      if (newGambarPath) {
        fs.unlink(path.join(__dirname, "..", newGambarPath), (err) => {
          // Perhatikan path.join
          if (err)
            console.error(
              `Failed to delete new uploaded image because tool not found: ${newGambarPath}`,
              err
            );
        });
      }
      return res.status(404).json({
        message: "Tool tidak ditemukan atau tidak ada perubahan yang relevan.",
      });
    }

    // 5. Update tabel 'jenis_skill_tools'
    // Ada dua pendekatan:
    // a) Jika 'jenis_skill_id' selalu ada dan hanya satu: UPDATE
    const updateJenisToolsSql = `UPDATE jenis_skill_tools SET jenis_skill_id = ? WHERE tools_id = ?`;
    await connection.execute(updateJenisToolsSql, [jenis_skill_id, toolId]);

    // b) Alternatif lebih aman jika hubungan jenis_skill_tools bisa berubah (hapus lalu insert)
    // await connection.execute(`DELETE FROM jenis_skill_tools WHERE tools_id = ?`, [toolId]);
    // await connection.execute(`INSERT INTO jenis_skill_tools (jenis_skill_id, tools_id) VALUES (?, ?)`, [jenis_skill_id, toolId]);

    // 6. Commit transaksi jika semua operasi database berhasil
    await connection.commit();

    // 7. Hapus gambar lama HANYA SETELAH transaksi berhasil di-commit
    if (newGambarPath && oldImagePath) {
      const fullOldPhotoPath = path.join(__dirname, "..", oldImagePath); // Perhatikan path.join
      fs.unlink(fullOldPhotoPath, (unlinkErr) => {
        if (unlinkErr && unlinkErr.code !== "ENOENT") {
          // Abaikan jika file tidak ditemukan
          console.error(
            `Error deleting old tool image: ${fullOldPhotoPath}`,
            unlinkErr
          );
        } else {
          console.log(`Old tool image deleted: ${fullOldPhotoPath}`);
        }
      });
    }

    res.status(200).json({ message: "Data tool berhasil diperbarui!" });
  } catch (error) {
    // 8. Rollback transaksi jika terjadi kesalahan
    if (connection) {
      await connection.rollback();
    }
    console.error("Error mengupdate tool:", error);

    // 9. Hapus gambar baru yang terupload jika terjadi error database
    if (newGambarPath) {
      fs.unlink(path.join(__dirname, "..", newGambarPath), (err) => {
        // Perhatikan path.join
        if (err)
          console.error(
            `Gagal menghapus file baru terupload karena error: ${newGambarPath}`,
            err
          );
      });
    }
    res.status(500).json({ message: "Gagal mengupdate data tool." });
  } finally {
    // 10. Pastikan koneksi dikembalikan ke pool
    if (connection) {
      connection.release();
    }
  }
});

app.get("/api/sheetTools/:id", async (req, res) => {
  // Mark function as async
  const jenisId = req.params.id;

  // Validate the 'jenisId' from the URL parameter
  if (isNaN(jenisId) || parseInt(jenisId) <= 0) {
    return res.status(400).json({ message: "ID jenis skill tidak valid." });
  }

  let connection; // Declare connection for use in try/finally

  try {
    // Get a connection from the database pool
    connection = await db.getConnection();

    const sql = `
      SELECT
          t.id,
          t.nama,
          t.keahlian,
          t.gambar,
          js.id AS jenis_skill_id,
          js.nama AS jenis_skill_nama
      FROM
          tools t
      LEFT JOIN
          jenis_skill_tools jst ON t.id = jst.tools_id
      LEFT JOIN
          jenis_skill js ON jst.jenis_skill_id = js.id
      WHERE
          js.id = ?
      GROUP BY
          t.id, t.nama, t.keahlian, t.gambar, js.id, js.nama
      ORDER BY
          t.nama ASC; -- Added ORDER BY for consistent results
    `;

    // Execute the query using connection.execute for parameter safety
    const [results] = await connection.execute(sql, [jenisId]);

    if (results.length === 0) {
      // It's possible for a valid jenisId to have no associated tools
      return res
        .status(404)
        .json({ message: "Tidak ada tools ditemukan untuk jenis skill ini." });
    }

    res.status(200).json({
      message: "Data tools berhasil diambil.",
      data: results,
    });
  } catch (error) {
    console.error("Error mengambil data tools berdasarkan jenis ID:", error); // More specific error message
    return res
      .status(500)
      .json({ message: "Terjadi kesalahan server saat mengambil data tools." });
  } finally {
    // Ensure the connection is released back to the pool
    if (connection) {
      connection.release();
    }
  }
});

app.get("/api/jenisTools/:id", async (req, res) => {
  // Mark function as async
  const JenisToolID = req.params.id;

  // Basic validation for the ID from the URL parameter
  if (isNaN(JenisToolID) || parseInt(JenisToolID) <= 0) {
    return res.status(400).json({ message: "ID jenis skill tidak valid." });
  }

  let connection; // Declare connection for use in try/finally

  try {
    // Get a connection from the database pool
    connection = await db.getConnection();

    const sql = "SELECT nama FROM jenis_skill WHERE id = ?";

    // Execute the query using connection.execute for parameter safety
    const [results] = await connection.execute(sql, [JenisToolID]);

    if (results.length === 0) {
      // If no results are found, it means the jenis skill with that ID doesn't exist
      return res.status(404).json({ message: "Jenis skill tidak ditemukan." });
    }

    res.status(200).json({
      message: "Data jenis skill berhasil diambil.",
      data: results, // Assuming you expect a single result for a specific ID
    });
  } catch (error) {
    console.error("Error mengambil data jenis skill berdasarkan ID:", error); // More specific error message
    return res.status(500).json({
      message: "Terjadi kesalahan server saat mengambil data jenis skill.",
    });
  } finally {
    // Ensure the connection is released back to the pool
    if (connection) {
      connection.release();
    }
  }
});

app.get("/api/projects", async (req, res) => {
  // Tandai fungsi sebagai 'async'
  let connection; // Deklarasikan 'connection' untuk akses di try/finally

  try {
    // Dapatkan koneksi dari database pool
    connection = await db.getConnection();

    const sql = "SELECT * FROM projects ORDER BY created_at DESC"; // Menambahkan ORDER BY untuk hasil yang konsisten

    // Jalankan query menggunakan connection.execute (atau connection.query)
    const [results] = await connection.execute(sql);

    if (results.length === 0) {
      // Jika tidak ada proyek yang ditemukan
      return res
        .status(404)
        .json({ message: "Tidak ada proyek yang ditemukan." });
    }

    res.status(200).json({
      message: "Data proyek berhasil diambil.",
      data: results,
    });
  } catch (error) {
    console.error("Error mengambil data proyek:", error); // Pesan error yang lebih spesifik
    return res.status(500).json({
      message: "Terjadi kesalahan server saat mengambil data proyek.",
    });
  } finally {
    // Pastikan koneksi dilepaskan kembali ke pool
    if (connection) {
      connection.release();
    }
  }
});

app.post("/api/projects", upload.array("images", 10), async (req, res) => {
  let { nama, detail, linkGithub, selectedTools } = req.body;

  try {
    selectedTools = JSON.parse(selectedTools);
  } catch (parseError) {
    console.error("Error parsing selectedTools:", parseError);
    return res.status(400).json({ message: "Data selectedTools tidak valid." });
  }

  const images = req.files;

  // Validasi input dari backend (penting!)
  if (
    !nama ||
    !detail ||
    !selectedTools ||
    selectedTools.length === 0 ||
    !images ||
    images.length === 0
  ) {
    if (images && images.length > 0) {
      images.forEach((file) => {
        fs.unlink(file.path, (err) => {
          if (err)
            console.error(`Failed to delete temporary file: ${file.path}`, err);
        });
      });
    }
    return res.status(400).json({
      message: "Semua field harus diisi.",
    });
  }

  let connection;

  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    //untuk input ke kolom projects
    const insertProjectsSql =
      "INSERT INTO projects (nama, detail, link_github) VALUES (?, ?, ?)";
    const [projectResult] = await connection.execute(insertProjectsSql, [
      nama,
      detail,
      linkGithub,
    ]);
    const newProjectsId = projectResult.insertId;

    //untuk input ke kolom projects_tools
    const projectsToolsPromises = selectedTools.map((selectedToolId) => {
      const insertProjectsToolSql =
        "INSERT INTO projects_tools (projects_id, tools_id) VALUES (?, ?)";
      return connection.execute(insertProjectsToolSql, [
        newProjectsId,
        selectedToolId,
      ]);
    });
    await Promise.all(projectsToolsPromises);

    //untuk input ke kolom projects_gambar
    const projectsGambarPromises = images.map((imageFile) => {
      const imagePath = `/uploads/${imageFile.filename}`;
      const insertProjectsGambarSql =
        "INSERT INTO projects_gambar (projects_id, gambar) VALUES (?, ?)";
      return connection.execute(insertProjectsGambarSql, [
        newProjectsId,
        imagePath,
      ]);
    });
    await Promise.all(projectsGambarPromises);
    await connection.commit();

    res.status(201).json({
      message: "projects berhasil ditambahkan!",
      projectsId: newProjectsId,
    });
  } catch (error) {
    if (connection) {
      await connection.rollback();
    }
    console.error("Error menambahkan projects:", error);
    if (images && images.length > 0) {
      images.forEach((file) => {
        fs.unlink(file.path, (err) => {
          if (err)
            console.error(`Gagal menghapus file temporer: ${file.path}`, err);
        });
      });
    }
    res.status(500).json({ message: "Gagal menambahkan projects." });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

app.get("/api/sheetProjects/:id", async (req, res) => {
  // Mark function as async
  const projectsId = req.params.id;

  // Validate the 'jenisId' from the URL parameter
  if (isNaN(projectsId) || parseInt(projectsId) <= 0) {
    return res.status(400).json({ message: "ID jenis skill tidak valid." });
  }

  let connection; // Declare connection for use in try/finally

  try {
    // Get a connection from the database pool
    connection = await db.getConnection();

    const sql = `
      SELECT
          *
      FROM
          projects
      WHERE
          id = ?
    `;

    // Execute the query using connection.execute for parameter safety
    const [results] = await connection.execute(sql, [projectsId]);

    if (results.length === 0) {
      // It's possible for a valid projectsId to have no associated tools
      return res.status(404).json({
        message: "Tidak ada project ditemukan untuk jenis skill ini.",
      });
    }

    res.status(200).json({
      message: "Data project berhasil diambil.",
      data: results,
    });
  } catch (error) {
    console.error("Error mengambil data project berdasarkan jenis ID:", error); // More specific error message
    return res
      .status(500)
      .json({ message: "Terjadi kesalahan server saat mengambil data tools." });
  } finally {
    // Ensure the connection is released back to the pool
    if (connection) {
      connection.release();
    }
  }
});

app.get("/api/sheetProjectsTools/:id", async (req, res) => {
  // Mark function as async
  const projectsId = req.params.id;

  // Validate the 'jenisId' from the URL parameter
  if (isNaN(projectsId) || parseInt(projectsId) <= 0) {
    return res.status(400).json({ message: "ID jenis skill tidak valid." });
  }

  let connection; // Declare connection for use in try/finally

  try {
    // Get a connection from the database pool
    connection = await db.getConnection();

    const sql = `
      SELECT
          t.nama,
          t.gambar
      FROM
          tools t
      LEFT JOIN
          projects_tools pt ON t.id = pt.tools_id
      WHERE
          pt.projects_id = ?
      GROUP BY
          t.nama, t.gambar
    `;

    // Execute the query using connection.execute for parameter safety
    const [results] = await connection.execute(sql, [projectsId]);

    if (results.length === 0) {
      // It's possible for a valid projectsId to have no associated tools
      return res.status(404).json({
        message: "Tidak ada project ditemukan untuk jenis skill ini.",
      });
    }

    res.status(200).json({
      message: "Data project berhasil diambil.",
      data: results,
    });
  } catch (error) {
    console.error("Error mengambil data project berdasarkan jenis ID:", error); // More specific error message
    return res
      .status(500)
      .json({ message: "Terjadi kesalahan server saat mengambil data tools." });
  } finally {
    // Ensure the connection is released back to the pool
    if (connection) {
      connection.release();
    }
  }
});

app.get("/api/sheetProjectsGambar/:id", async (req, res) => {
  // Mark function as async
  const projectsId = req.params.id;

  // Validate the 'jenisId' from the URL parameter
  if (isNaN(projectsId) || parseInt(projectsId) <= 0) {
    return res.status(400).json({ message: "ID jenis skill tidak valid." });
  }

  let connection; // Declare connection for use in try/finally

  try {
    // Get a connection from the database pool
    connection = await db.getConnection();

    const sql = `
      SELECT
          *
      FROM
          projects_gambar
      WHERE
          projects_id = ?
    `;

    // Execute the query using connection.execute for parameter safety
    const [results] = await connection.execute(sql, [projectsId]);

    if (results.length === 0) {
      // It's possible for a valid projectsId to have no associated tools
      return res.status(404).json({
        message: "Tidak ada project ditemukan untuk jenis skill ini.",
      });
    }

    res.status(200).json({
      message: "Data project berhasil diambil.",
      data: results,
    });
  } catch (error) {
    console.error("Error mengambil data project berdasarkan jenis ID:", error); // More specific error message
    return res
      .status(500)
      .json({ message: "Terjadi kesalahan server saat mengambil data tools." });
  } finally {
    // Ensure the connection is released back to the pool
    if (connection) {
      connection.release();
    }
  }
});

// Route Sederhana untuk Menguji Koneksi Server (tetap biarkan)
app.get("/", (req, res) => {
  res.send("Server Node.js (Backend) berjalan dan terhubung ke MySQL!");
});

// --- Mulai Server ---
app.listen(PORT, () => {
  console.log(`Server Node.js berjalan di http://localhost:${PORT}`);
});
