import 'dotenv/config';
import '../src/config/mongooseSetup.js';
import mongoose from 'mongoose';
import readline from 'node:readline';
import Tenant from '../src/models/Tenant.js';
import Branch from '../src/models/Branch.js';
import User from '../src/models/User.js';
import Setting from '../src/models/Setting.js';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const ask = (label, fallback = '') => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const hint = fallback ? ` [${fallback}]` : '';
  rl.question(`${label}${hint}: `, (answer) => {
    rl.close();
    resolve((answer.trim() || fallback).trim());
  });
});

function askSecret(label) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('Run this command from an interactive terminal so the owner password can be entered privately.');
  }

  const wasRaw = input.isRaw;
  process.stdout.write(label);
  input.setRawMode(true);
  input.resume();

  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error) => {
      input.off('data', onData);
      input.setRawMode(wasRaw);
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\u0003') return finish(new Error('Bootstrap cancelled.'));
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0008' || char === '\u007f') {
          if (value) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        if (char >= ' ' && char !== '\u007f') {
          value += char;
          process.stdout.write('*');
        }
      }
    };
    input.on('data', onData);
  });
}

function assertConfig() {
  const uri = process.env.MONGO_URI?.trim();
  if (!uri) throw new Error('MONGO_URI is missing. Set it in server/.env or the deployment environment.');
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'change-this-secret' || process.env.JWT_SECRET.length < 32) {
    throw new Error('Set a private JWT_SECRET of at least 32 characters before bootstrapping.');
  }
  let databaseInUri = '';
  try { databaseInUri = new URL(uri).pathname.replace(/^\/+|\/+$/g, ''); } catch {}
  if (!databaseInUri) throw new Error('MONGO_URI must include the intended database name in its path.');
  return uri;
}

async function assertEmptyDatabase(db) {
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const populated = [];
  for (const { name } of collections) {
    if (name.startsWith('system.')) continue;
    if (await db.collection(name).findOne({}, { projection: { _id: 1 } })) populated.push(name);
  }
  if (populated.length) {
    throw new Error(`Database is not empty (${populated.join(', ')}). Nothing was changed. Use a new database name for a fresh setup.`);
  }
}

async function collectSetup() {
  console.log('\nCreate the first Avira POS shop and owner account.');
  const shopName = await ask('Shop name');
  if (!shopName) throw new Error('Shop name is required.');

  const suggestedCode = shopName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) || 'SHOP';
  const tenantCode = (await ask('Shop code (letters/numbers)', suggestedCode)).toUpperCase();
  if (!/^[A-Z0-9]{2,24}$/.test(tenantCode)) throw new Error('Shop code must be 2–24 letters or numbers.');

  const branchName = await ask('Main branch name', 'Main Shop');
  const branchCode = (await ask('Main branch code', 'MAIN')).toUpperCase();
  if (!branchName || !/^[A-Z0-9]{1,12}$/.test(branchCode)) throw new Error('Enter a branch name and a branch code of up to 12 letters or numbers.');

  const ownerName = await ask('Owner name');
  const ownerUsername = (await ask('Owner login username')).toLowerCase();
  if (!ownerName || !/^[a-z0-9._-]{3,40}$/.test(ownerUsername)) {
    throw new Error('Owner name is required. Username must be 3–40 characters: letters, numbers, dot, underscore or hyphen.');
  }

  const address = await ask('Shop address (optional)');
  const phone = await ask('Shop phone (optional)');
  const gstin = (await ask('GSTIN (optional)')).toUpperCase();
  if (gstin && !GSTIN.test(gstin)) throw new Error('GSTIN is invalid. Leave it blank and set it later in Settings if needed.');

  const password = await askSecret('Owner password (minimum 12 characters): ');
  const passwordAgain = await askSecret('Confirm owner password: ');
  if (password.length < 12) throw new Error('Owner password must be at least 12 characters.');
  if (password !== passwordAgain) throw new Error('Owner passwords do not match.');
  if (password.toLowerCase() === ownerUsername) throw new Error('Owner password must not match the username.');

  return { shopName, tenantCode, branchName, branchCode, ownerName, ownerUsername, address, phone, gstin, password };
}

let connected = false;
try {
  const uri = assertConfig();
  await mongoose.connect(uri);
  connected = true;

  const databaseName = mongoose.connection.db.databaseName;
  if (['admin', 'local', 'config'].includes(databaseName.toLowerCase())) {
    throw new Error(`Refusing to bootstrap MongoDB's reserved "${databaseName}" database.`);
  }

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw new Error('MongoDB must be a replica set or Atlas cluster; this app uses transactions.');
  }

  console.log(`\nTarget MongoDB host: ${new URL(uri).host}`);
  console.log(`Target database: ${databaseName}`);
  await assertEmptyDatabase(mongoose.connection.db);
  console.log('Database is empty; the bootstrap will create records only and will not delete data.');

  const setup = await collectSetup();
  const confirmation = await ask(`Type the database name "${databaseName}" to confirm`);
  if (confirmation !== databaseName) throw new Error('Database name did not match. Bootstrap cancelled without writing data.');

  const session = await mongoose.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      const [tenant] = await Tenant.create([{ name: setup.shopName, code: setup.tenantCode }], { session });
      const [branch] = await Branch.create([{
        tenant: tenant._id,
        name: setup.branchName,
        code: setup.branchCode,
        address: setup.address || undefined,
        phone: setup.phone || undefined,
        gstin: setup.gstin || undefined,
      }], { session });
      const [owner] = await User.create([{
        tenant: tenant._id,
        name: setup.ownerName,
        username: setup.ownerUsername,
        password: setup.password,
        role: 'owner',
        branch: branch._id,
      }], { session });
      const [setting] = await Setting.create([{
        tenant: tenant._id,
        branch: branch._id,
        shopName: setup.shopName,
        address: setup.address || undefined,
        phone: setup.phone || undefined,
        gstin: setup.gstin || undefined,
        stateCode: setup.gstin ? setup.gstin.slice(0, 2) : undefined,
        timezone: 'Asia/Kolkata',
      }], { session });
      created = { tenant, branch, owner, setting };
    });
  } finally {
    await session.endSession();
  }

  console.log('\nBootstrap complete.');
  console.log(`Shop: ${created.tenant.name} (${created.tenant.code})`);
  console.log(`Branch: ${created.branch.name} (${created.branch.code})`);
  console.log(`Owner login: ${created.owner.username}`);
  console.log('No sample inventory or metal rates were added. Sign in and set today’s actual rates in Daily Rates.');
} catch (error) {
  console.error(`\nBootstrap failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (connected) await mongoose.disconnect();
}
