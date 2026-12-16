import { connect } from "cloudflare:sockets";
import { unaryGrpc, GrpcError } from "./grpc-h2c.js";
import {
  all, asHex, asNumber, asString, concat, decode, first, fromHex,
  packedNumbers, pBool, pBytes, pString, pVar,
} from "./proto.js";

export { GrpcError };

export class Hypersnap {
  constructor(env) {
    this.host = env.HYPERSNAP_GRPC_HOST || "grpc.castrater.xyz";
    this.port = Number(env.HYPERSNAP_GRPC_PORT || 3383);
  }

  call(method, request = new Uint8Array()) {
    return unaryGrpc({
      connectFn: ({ hostname, port }) => connect({ hostname, port }),
      host: this.host,
      port: this.port,
      path: `/HubService/${method}`,
      request,
    });
  }

  async registrationInfo() {
    const r = decode(await this.call("GetNativeRegistrationInfo"));
    return {
      active: Boolean(first(r, 1)),
      nextBlock: asNumber(first(r, 2)),
      anchorBlockHeight: asNumber(first(r, 3)),
      anchorBlockHash: asHex(first(r, 4)),
      minDifficultyBits: asNumber(first(r, 5)),
      anchorWindow: asNumber(first(r, 6)),
    };
  }

  async nativeAccount(custodyHex) {
    const request = concat(pVar(1, 0), pBytes(2, fromHex(custodyHex)));
    const r = decode(await this.call("GetNativeAccount", request));
    return { fid: String(first(r, 1)) };
  }

  async signers(fid) {
    const r = decode(await this.call("GetSignersByFid", pVar(1, BigInt(fid))));
    return all(r, 1).map((raw) => {
      const s = decode(raw);
      const packed = first(s, 9);
      const scopes = packed instanceof Uint8Array
        ? packedNumbers(packed)
        : all(s, 9).map((x) => Number(x));
      return {
        key: asHex(first(s, 2)),
        scopes,
        expiresAt: asNumber(first(s, 8)),
      };
    });
  }

  async cast(fid, hashHex) {
    const request = concat(pVar(1, BigInt(fid)), pBytes(2, fromHex(hashHex)));
    const message = decode(await this.call("GetCast", request));
    const data = decode(first(message, 1));
    const body = decode(first(data, 5));
    return {
      fid: String(first(data, 2)),
      text: asString(first(body, 4)),
      hash: asHex(first(message, 2)),
    };
  }

  async castsByParent({ parentUrl, parentFid, parentHash }) {
    let request;
    if (parentUrl) {
      request = concat(pString(5, parentUrl), pVar(2, 50), pBool(4, true));
    } else {
      const parent = concat(pVar(1, BigInt(parentFid)), pBytes(2, fromHex(parentHash)));
      request = concat(pBytes(1, parent), pVar(2, 50), pBool(4, true));
    }
    const r = decode(await this.call("GetCastsByParent", request));
    return all(r, 1).map((raw) => {
      const message = decode(raw);
      const data = decode(first(message, 1));
      const body = decode(first(data, 5));
      const parentRaw = first(body, 3);
      const parent = parentRaw ? decode(parentRaw) : null;
      return {
        fid: String(first(data, 2)),
        hash: asHex(first(message, 2)),
        text: asString(first(body, 4)),
        timestamp: asNumber(first(data, 3)),
        parentFid: parent ? String(first(parent, 1)) : null,
        parentHash: parent ? asHex(first(parent, 2)) : null,
        parentUrl: asString(first(body, 7)) || null,
      };
    });
  }

  async profile(fid) {
    const r = decode(await this.call("GetUserDataByFid", pVar(1, BigInt(fid))));
    const names = { 1: "pfp", 2: "display", 3: "bio", 4: "url", 5: "username", 8: "twitter" };
    const profile = {};
    for (const raw of all(r, 1)) {
      const message = decode(raw);
      const data = decode(first(message, 1));
      const body = decode(first(data, 12));
      const type = asNumber(first(body, 1));
      profile[names[type] || String(type)] = asString(first(body, 2));
    }
    return { fid: String(fid), profile };
  }

  async submit(rawMessage) {
    const parsed = decode(rawMessage);
    const dataRaw = first(parsed, 1);
    const hash = first(parsed, 2);
    const dataBytes = first(parsed, 7);
    if (!dataRaw || !hash || !dataBytes) throw new Error("bad message");
    const data = decode(dataRaw);
    await this.call("SubmitMessage", rawMessage);
    return { submitted: true, hash: asHex(hash), type: asNumber(first(data, 1)) };
  }
}
