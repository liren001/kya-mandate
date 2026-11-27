// KYA bootstrap: testnet identity -> owner account (cred 0) + agent wallet (cred 1) -> faucet -> balances
import * as ccd from '@concordium/web-sdk';
import { ConcordiumGRPCNodeClient, credentials } from '@concordium/web-sdk/nodejs';
import fs from 'node:fs';
import crypto from 'node:crypto';

const NET = 'Testnet';
const PROXY = 'https://wallet-proxy.testnet.concordium.com';
const START = 'https://id-service.testnet.concordium.com/api/v1/identity';
fs.mkdirSync('secrets', { recursive: true }); fs.mkdirSync('out', { recursive: true }); fs.chmodSync('secrets', 0o700);
const save = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 1));
const load = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (s) => console.log('[' + new Date().toISOString().slice(11, 19) + '] ' + s);

let seedHex;
if (fs.existsSync('secrets/seed.hex')) seedHex = fs.readFileSync('secrets/seed.hex', 'utf8').trim();
else { seedHex = crypto.randomBytes(64).toString('hex'); fs.writeFileSync('secrets/seed.hex', seedHex, { mode: 0o600 }); step('new seed generated'); }
const wallet = ccd.ConcordiumHdWallet.fromHex(seedHex, NET);
const client = new ConcordiumGRPCNodeClient('grpc.testnet.concordium.com', 20000, credentials.createSsl(), {}, 30000);

let ctx, idObj;
if (!fs.existsSync('out/identity-object.json')) {
    const ips = await (await fetch(PROXY + '/v0/ip_info')).json();
    const ip = ips.find((i) => i.ipInfo.ipIdentity === 0);
    const gc = await client.getCryptographicParameters();
    ctx = { ipInfo: ip.ipInfo, arsInfos: ip.arsInfos };
    const identityIndex = 0, ipIdentity = ip.ipInfo.ipIdentity;
    const identityRequest = ccd.createIdentityRequestWithKeys({
        arsInfos: ip.arsInfos,
        arThreshold: Math.min(Object.keys(ip.arsInfos).length - 1, 255),
        ipInfo: ip.ipInfo,
        globalContext: gc,
        idCredSec: wallet.getIdCredSec(ipIdentity, identityIndex).toString('hex'),
        prfKey: wallet.getPrfKey(ipIdentity, identityIndex).toString('hex'),
        blindingRandomness: wallet.getSignatureBlindingRandomness(ipIdentity, identityIndex).toString('hex'),
    });
    save('out/identity-request.json', identityRequest); save('out/identity-context.json', ctx);
    step('identity request built; IP identity ' + ipIdentity);
    const params = new URLSearchParams({ scope: 'identity', response_type: 'code', redirect_uri: 'ConcordiumRedirectToken', state: JSON.stringify({ idObjectRequest: identityRequest }) });
    let cookie = '';
    const req = async (u, opts = {}) => {
        const res = await fetch(u, { redirect: 'manual', ...opts, headers: { ...(opts.headers ?? {}), ...(cookie ? { cookie } : {}) } });
        const sc = res.headers.getSetCookie?.() ?? [];
        if (sc.length) cookie = sc.map((c) => c.split(';')[0]).join('; ');
        return res;
    };
    const r0 = await req(START + '?' + params.toString());
    const formUrl = r0.headers.get('location');
    if (!formUrl) throw new Error('no form redirect: ' + r0.status + ' ' + (await r0.text()).slice(0, 300));
    step('form: ' + formUrl.slice(0, 90));
    const r1 = await req(formUrl);
    const html = await r1.text();
    const val = (n) => html.match(new RegExp(`name="${n}" value="([^"]*)"`))?.[1] ?? '';
    const body = new URLSearchParams({
        id_cred_pub: val('id_cred_pub'), endpoint_version: val('endpoint_version'), id_cred_pub_signature: val('id_cred_pub_signature'),
        expiry: '2030-12', firstName: process.env.ID_FIRST_NAME, lastName: process.env.ID_LAST_NAME, sex: '1', dob: '19900101',
        countryOfResidence: 'ID', nationality: 'ID', idDocType: '1', idDocNo: 'T0000001', idDocIssuer: 'ID',
        idDocIssuedAt: '20240101', idDocExpiresAt: '20340101', nationalIdNo: 'N-0000001', taxIdNo: 'T-0000001',
    });
    const r2 = await req(new URL('/api/submit', formUrl).toString(), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    step('submit status ' + r2.status);
    let cb = r2.headers.get('location');
    if (!cb) throw new Error('unexpected submit: ' + (await r2.text()).slice(0, 600));
    if (!cb.startsWith('ConcordiumRedirectToken')) {
        let u = new URL(cb, formUrl).toString();
        for (let i = 0; i < 10; i++) {
            const r = await req(u); const loc = r.headers.get('location'); step('hop ' + i + ' ' + r.status);
            if (!loc) throw new Error('chain ended without callback');
            if (loc.startsWith('ConcordiumRedirectToken')) { cb = loc; break; }
            u = new URL(loc, u).toString();
        }
    }
    const codeUri = cb.split('#code_uri=')[1];
    if (!codeUri) throw new Error('no code_uri: ' + cb.slice(0, 200));
    step('polling identity object...');
    let token = null;
    for (let a = 0; a < 36; a++) {
        const j = await (await fetch(codeUri)).json();
        if (j.status === 'done') { token = j.token; break; }
        if (j.status === 'error') throw new Error('IdP error: ' + j.detail);
        await sleep(5000);
    }
    if (!token) throw new Error('identity pending');
    idObj = token.identityObject; save('out/identity-object.json', idObj);
} else { idObj = load('out/identity-object.json'); ctx = load('out/identity-context.json'); }
step('identity object ready');

const gc2 = await client.getCryptographicParameters();
const accounts = {};
for (const [credNumber, label] of [[0, 'owner'], [1, 'agent']]) {
    const f = `out/account-${label}.json`;
    if (fs.existsSync(f)) { accounts[label] = load(f); step(label + ' account exists ' + accounts[label].address); continue; }
    const expiry = ccd.TransactionExpiry.fromDate(new Date(Date.now() + 3600000));
    const credTx = ccd.createCredentialPayload({ ipInfo: ctx.ipInfo, globalContext: gc2, arsInfos: ctx.arsInfos, idObject: idObj.value, revealedAttributes: [], seedAsHex: seedHex, net: NET, identityIndex: 0, credNumber }); credTx.expiry = expiry;
    const sk = wallet.getAccountSigningKey(ctx.ipInfo.ipIdentity, 0, credNumber);
    const sigs = [await ccd.signCredentialTransaction(credTx, sk.toString('hex'))];
    const addr = ccd.getAccountAddress(credTx.unsignedCdi.credId).address;
    const payload = ccd.serializeCredentialDeploymentPayload(sigs, credTx);
    await client.sendCredentialDeploymentTransaction(payload, expiry);
    accounts[label] = { address: addr, identityIndex: 0, credNumber, label };
    save(f, accounts[label]); step(label + ' account submitted: ' + addr);
    await sleep(6000);
}
for (const label of ['owner', 'agent']) {
    const a = accounts[label].address;
    try { const r = await fetch(`${PROXY}/v0/testnetGTUDrop/${a}`, { method: 'PUT' }); step(label + ' faucet HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120)); }
    catch (e) { step(label + ' faucet ERR ' + String(e).slice(0, 120)); }
}
let bal = null;
for (let a = 0; a < 12; a++) {
    try {
        bal = {};
        for (const label of ['owner', 'agent']) bal[label] = (await client.getAccountInfo(ccd.AccountAddress.fromBase58(accounts[label].address))).accountAmount.toString();
        break;
    } catch (e) { bal = null; step('balance wait ' + a + ': ' + String(e).slice(0, 90)); await sleep(5000); }
}
if (bal) { save('out/balances.json', bal); step('balances (microCCD): ' + JSON.stringify(bal)); }
step('DONE');
process.exit(0);
