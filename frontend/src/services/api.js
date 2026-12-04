import axios from "axios";

const isLocalEnvironment =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

const API_BASE_URL =
  process.env.REACT_APP_API_BASE_URL ||
  (isLocalEnvironment ? "http://127.0.0.1:5000" : "https://watchly-api-16s6.onrender.com");

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// Token Interceptor to attach token to API requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers["Authorization"] = `Bearer ${token}`;
  }
  return config;
}, (error) => {
  return Promise.reject(error);
});

// Response Interceptor to handle errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response) {
      console.error('API Error:', error.response.data);
      if (error.response.status === 401) {
        // Token expired or invalid — clear it and redirect
        localStorage.removeItem("token");
        window.location.href = "/login";
      }
    } else if (error.request) {
      console.error('Network Error:', error.request);
    } else {
      console.error('Unknown Error:', error.message);
    }
    return Promise.reject(error);
  }
);

// User Authentication
export const registerUser = (userData) => api.post("/auth/register", userData);
export const loginUser = async (userData) => {
  const response = await api.post("/auth/login", userData);
  if (response.data.access_token) {
    localStorage.setItem("token", response.data.access_token);
  }
  return response;
};
export const getProfile = () => api.get("/auth/profile");

// Websites
export const getWebsites = () => api.get("/websites");
export const addWebsite = (websiteData) => api.post("/websites/add", websiteData);
export const deleteWebsite = (websiteId) => api.delete(`/websites/delete/${websiteId}`);
export const deleteAllWebsites = () => api.delete("/websites/");

// Metrics
export const getMetrics = (websiteId) => api.get(`/metrics?website_id=${websiteId}`);
export const addMetric = (metricData) => api.post("/metrics/add", metricData);
// Real per-day uptime history (last `days` days) for a website
export const getUptimeHistory = (websiteId, days = 90) =>
  api.get(`/metrics/uptime-history?website_id=${websiteId}&days=${days}`);

// Alerts
export const getAlerts = (websiteId) => api.get(`/alerts?website_id=${websiteId}`);
export const updateAlert = (alertId, status) => api.patch(`/alerts/${alertId}`, { status });

// Dashboard
export const getDashboardSummary = () => api.get("/dashboard/summary");

// Billing
export const getBillingPlan = () => api.get("/billing/plan");
export const startCheckout = (priceId) => api.post("/billing/create-checkout-session", { price_id: priceId });
export const openBillingPortal = () => api.post("/billing/portal");

// Analytics
export const getAnalyticsSummary = () => api.get("/analytics/summary");

// Containers
export const getContainers = () => api.get("/containers/");
export const getContainerSummary = () => api.get("/containers/summary");
export const addContainer = (data) => api.post("/containers/", data);
export const updateContainer = (id, data) => api.patch(`/containers/${id}`, data);
export const deleteContainer = (id) => api.delete(`/containers/${id}`);

// Deployments
export const getDeployments = () => api.get("/deployments/");
export const getDeploymentSummary = () => api.get("/deployments/summary");
export const addDeployment = (data) => api.post("/deployments/", data);
export const deleteDeployment = (id) => api.delete(`/deployments/${id}`);

// Pipelines
export const getPipelines = () => api.get("/pipelines/");
export const getPipelineSummary = () => api.get("/pipelines/summary");
export const addPipeline = (data) => api.post("/pipelines/", data);
export const deletePipeline = (id) => api.delete(`/pipelines/${id}`);

// Logs
// filters: level, search, log_group, since, until (ISO 8601). Empty values are left out.
export const getLogs = (filters) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
        if (value && value !== 'ALL') params.append(key, value);
    });
    return api.get(`/logs/?${params.toString()}`);
};
export const getLogGroups = () => api.get("/logs/groups");
export const addLog = (data) => api.post("/logs/", data);
export const deleteLog = (id) => api.delete(`/logs/${id}`);
export const clearLogs = () => api.delete("/logs/clear");
export const analyzeLogsWithAI = () => api.post("/logs/analyze");

// API Monitoring
export const getApiMonitoringSummary = () => api.get("/api-monitoring/summary");

// Security
export const getSecurityFindings = () => api.get("/security/");
export const getSecuritySummary = () => api.get("/security/summary");
export const addSecurityFinding = (data) => api.post("/security/", data);
export const updateSecurityFinding = (id, data) => api.patch(`/security/${id}`, data);
export const deleteSecurityFinding = (id) => api.delete(`/security/${id}`);

// Telemetry (OpenTelemetry APM)
export const getTelemetryRoutes = () => api.get("/telemetry/routes");
export const getTelemetryTraces = (limit = 50) => api.get(`/telemetry/traces?limit=${limit}`);

// Projects: customer apps that send their own OpenTelemetry data to /v1/traces
export { API_BASE_URL };
export const getProjects = () => api.get("/projects");
export const createProject = (name) => api.post("/projects", { name });
export const rotateProjectKey = (id) => api.post(`/projects/${id}/rotate-key`);
export const getProjectFilters = (id) => api.get(`/projects/${id}/filters`);
export const getProjectTraffic = (id, params) => api.get(`/projects/${id}/traffic`, { params });
export const getAgentRuns = (id, params) => api.get(`/projects/${id}/runs`, { params });
export const getTrace = (id, traceId) => api.get(`/projects/${id}/traces/${traceId}`);
export const getAgentRunSummary = (id, params) => api.get(`/projects/${id}/runs/summary`, { params });
export const resolveAgentIncident = (id, incidentId) => api.post(`/projects/${id}/incidents/${incidentId}/resolve`);

// Fetch Website Metrics (Uptime & Response Time)
export const fetchWebsiteMetrics = async (websiteId) => {
  try {
    const response = await api.get(`/metrics?website_id=${websiteId}&limit=10`);

    if (response.data.length > 0) {
      // With no checks yet the API returns one placeholder row without a timestamp; it is not a check.
      const validMetrics = response.data.filter(m => m.timestamp && m.uptime !== null && !isNaN(m.uptime));
      if (validMetrics.length === 0) return { uptime: 0, response_time: 0, hasData: false };

      const totalUptime = validMetrics.reduce((sum, metric) => sum + metric.uptime, 0);
      const averageUptime = totalUptime / validMetrics.length;
      const averageResponseTime = validMetrics.reduce((sum, metric) => sum + metric.response_time, 0) / validMetrics.length;

      return {
        uptime: averageUptime, // ✅ Ensure valid uptime
        response_time: averageResponseTime || 0,
        hasData: true,
      };
    } else {
      return { uptime: 0, response_time: 0, hasData: false };
    }
  } catch (error) {
    console.error("API Error:", error.response?.data || error.message);
    return { uptime: 0, response_time: 0 };
  }
};

// Fetch all websites from the backend
export const fetchWebsites = async () => {
  try {
    const response = await api.get("/websites");

    const websitesWithMetrics = await Promise.all(response.data.map(async (site) => {
      const metrics = await fetchWebsiteMetrics(site.id);
      return {
        ...site,
        uptime: metrics.uptime ?? 0,  // Ensure uptime defaults to 0 if undefined
        response_time: metrics.response_time ?? 0,  // Ensure response_time has fallback
      };
    }));

    return websitesWithMetrics;
  } catch (error) {
    console.error("Failed to fetch websites:", error);
    return []; // Return an empty array if the request fails
  }
};

// Function to calculate uptime percentage
export const calculateUptimePercentage = (websites) => {
  if (!websites.length) return 0;

  const totalUptime = websites.reduce((sum, site) => sum + (site.uptime || 0), 0);
  return (totalUptime / websites.length) * 100;  // Convert to percentage properly
};

// Function to calculate average response time
export const calculateAverageResponseTime = (websites) => {
  if (websites.length === 0) return 0;

  const totalResponseTime = websites.reduce((sum, site) => sum + (site.response_time || 0), 0);
  return (totalResponseTime / websites.length).toFixed(2); // Keep two decimal places
};

export default api;

