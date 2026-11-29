import assert from "node:assert/strict";
import { test } from "node:test";
import { addressesFromDns, combineDns, isPublicAddress, parseMonitorUrl } from "../src/ssrf.ts";

test("literal private, link-local, and metadata targets are blocked", () => {
  const blocked = [
    "http://127.0.0.1/",
    "http://127.0.0.01/",
    "http://10.1.2.3/",
    "http://192.168.0.5/admin",
    "http://172.16.0.1/",
    "http://169.254.169.254/latest/meta-data",
    "http://0.0.0.0/",
    "http://2130706433/",
    "http://0x7f000001/",
    "http://[::1]/",
    "http://[fe80::1]/",
    "http://[fd00::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://localhost/",
    "http://metadata.google.internal/",
    "https://user:pass@example.com/",
    "file:///etc/passwd",
    "http://example.internal/",
  ];
  for (const url of blocked) {
    const parsed = parseMonitorUrl(url);
    assert.notEqual(parsed.kind, "name", url);
    assert.notEqual(parsed.kind, "ip", url);
  }
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("172.32.0.1"), true);
  assert.equal(isPublicAddress("2001:4860:4860::8888"), true);
  assert.equal(isPublicAddress("127.0.0.1"), false);
  const allowed = parseMonitorUrl("https://example.com/status");
  assert.equal(allowed.kind, "name");
  if (allowed.kind === "name") assert.equal(allowed.hostname, "example.com");
});

test("dns answers that point at private addresses are blocked", () => {
  assert.equal(addressesFromDns({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] }, "A"), "public");
  assert.equal(addressesFromDns({ Status: 0, Answer: [{ type: 1, data: "127.0.0.1" }] }, "A"), "blocked");
  assert.equal(addressesFromDns({ Status: 0, Answer: [{ type: 28, data: "::1" }] }, "AAAA"), "blocked");
  assert.equal(addressesFromDns({ Status: 3, Answer: [] }, "A"), "nxdomain");
  assert.equal(addressesFromDns({ Status: 0, Answer: [] }, "A"), "nxdomain");
  assert.equal(combineDns("public", "nxdomain"), "public");
  assert.equal(combineDns("public", "blocked"), "blocked");
  assert.equal(combineDns("nxdomain", "nxdomain"), "nxdomain");
  assert.equal(combineDns("unavailable", "nxdomain"), "unavailable");
});
