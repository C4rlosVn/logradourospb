'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'dados');
const UPLOAD_DIR = path.join(DATA_DIR, 'pdfs');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'logradouros.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

// Migrações versionadas: acrescente novos passos ao final da lista.
const MIGRATIONS = [
  `
  CREATE TABLE logradouros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo TEXT,
    tipo TEXT NOT NULL,
    nome TEXT NOT NULL,
    bairro TEXT,
    cep TEXT,
    lei_planilha TEXT,
    metragem TEXT,
    inscricao TEXT,
    observacoes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_logr_codigo ON logradouros(codigo);
  CREATE TABLE leis (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    logradouro_id INTEGER NOT NULL REFERENCES logradouros(id) ON DELETE CASCADE,
    numero TEXT NOT NULL,
    ano INTEGER NOT NULL,
    link TEXT,
    pdf_arquivo TEXT,
    pdf_nome TEXT,
    pdf_tamanho INTEGER,
    observacoes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_leis_logr ON leis(logradouro_id);
  CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
    nome TEXT NOT NULL,
    senha_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE sessoes (
    token TEXT PRIMARY KEY,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    expira_em INTEGER NOT NULL
  );
  CREATE TABLE importacoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    arquivo TEXT,
    usuario TEXT,
    novos INTEGER, atualizados INTEGER, inalterados INTEGER, ignorados INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  `,
  // 2) Mapa Municipal: equipamentos públicos.
  `
  CREATE TABLE equipamentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    categoria TEXT NOT NULL,
    lat REAL,
    lng REAL,
    endereco TEXT,
    bairro TEXT,
    cep TEXT,
    telefone TEXT,
    horario TEXT,
    observacoes TEXT,
    fonte TEXT,
    osm_id TEXT,
    posicao_conferida INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_equip_categoria ON equipamentos(categoria);
  `,
  // 3) Imóveis da Prefeitura (matrículas do patrimônio municipal).
  `
  CREATE TABLE imoveis (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    matricula TEXT NOT NULL UNIQUE,
    inscricao TEXT,
    referencia TEXT,
    documento TEXT,
    metodo TEXT NOT NULL,
    lat REAL,
    lng REAL,
    perimetro TEXT,
    coordenada_registrada TEXT,
    via_osm TEXT,
    obs_relatorio TEXT,
    observacoes TEXT,
    posicao_ajustada INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  `,
  // 4) Registro de auditoria: só aceita inclusão.
  `
  CREATE TABLE auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quando TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    usuario TEXT NOT NULL,
    usuario_nome TEXT NOT NULL,
    acao TEXT NOT NULL,
    entidade TEXT NOT NULL,
    entidade_id INTEGER,
    ref_id INTEGER,
    rotulo TEXT NOT NULL,
    campos TEXT NOT NULL,
    origem TEXT,
    busca TEXT NOT NULL
  );
  CREATE INDEX idx_aud_entidade ON auditoria(entidade, entidade_id);
  CREATE INDEX idx_aud_ref ON auditoria(ref_id);
  CREATE TRIGGER auditoria_sem_alterar BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT, 'O registro de auditoria não pode ser alterado.'); END;
  CREATE TRIGGER auditoria_sem_excluir BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT, 'O registro de auditoria não pode ser excluído.'); END;
  `,
  // 5) Administrador único (o primeiro usuário) e permissões por pessoa.
  `
  ALTER TABLE usuarios ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE usuarios ADD COLUMN permissoes TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE usuarios ADD COLUMN ativo INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE usuarios ADD COLUMN trocar_senha INTEGER NOT NULL DEFAULT 0;
  UPDATE usuarios SET admin = 1 WHERE id = (SELECT MIN(id) FROM usuarios);
  CREATE UNIQUE INDEX idx_usuarios_admin ON usuarios(admin) WHERE admin = 1;
  `,
];

db.exec('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)');
const row = db.prepare('SELECT v FROM schema_version').get();
let version = row ? row.v : 0;
if (!row) db.prepare('INSERT INTO schema_version (v) VALUES (0)').run();
while (version < MIGRATIONS.length) {
  db.exec('BEGIN');
  try {
    db.exec(MIGRATIONS[version]);
    version++;
    db.prepare('UPDATE schema_version SET v = ?').run(version);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { db, tx, DATA_DIR, UPLOAD_DIR };
