import React, { act } from "react";
import { createRoot } from "react-dom/client";
import WebsiteMonitorUI from "./WebsiteMonitorUI";
import { fetchWebsiteMetrics } from "../services/api";

jest.mock("./DashboardLayout", () => ({ children }) => children);
jest.mock("./StatsGrid", () => () => null);
// Jest cannot resolve react-router-dom v7 through its package exports, so the one hook the page uses is mocked.
jest.mock("react-router-dom", () => ({ useLocation: () => ({ search: "" }) }), { virtual: true });
jest.mock("../hooks/use-toast", () => ({ useToast: () => ({}) }));
jest.mock("../hooks/useWebsites", () => {
  const websites = [1, 2, 3].map(id => ({ id, url: "https://example.com/" + id }));
  return () => ({ websites });
});
jest.mock("../services/api", () => ({
  __esModule: true,
  default: { get: async () => ({ data: [] }) },
  fetchWebsiteMetrics: jest.fn(),
}));

test("waits for real metrics before showing a monitor's status", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const resolve = {};
  fetchWebsiteMetrics.mockImplementation(id => new Promise(done => { resolve[id] = done; }));
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<WebsiteMonitorUI />));
    const statuses = () => [...container.querySelectorAll("tbody tr")].map(row => row.cells[2].textContent.trim());
    expect(statuses()).toEqual(["Loading…", "Loading…", "Loading…"]);
    await act(async () => {
      resolve[1]({ hasData: true, uptime: 0, response_time: 20 });
      resolve[2]({ hasData: false });
      resolve[3]({ uptime: 0, response_time: 0 });
    });
    expect(statuses()).toEqual(["Down", "Pending", "Unavailable"]);
  } finally {
    await act(async () => root.unmount());
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});
