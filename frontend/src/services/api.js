import axios from "axios";

const isLocalEnvironment =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

// Create React App inlines REACT_APP_* at build time. Production Pages builds
// must set REACT_APP_API_BASE_URL to the Worker URL or requests hit the Pages host.
const API_BASE_URL =
  process.env.REACT_APP_API_BASE_URL ||
  (isLocalEnvironment ? "http://127.0.0.1:8787" : "");

if (!process.env.REACT_APP_API_BASE_URL && !isLocalEnvironment) {
  console.error("REACT_APP_API_BASE_URL was not set. Rebuild with the Worker URL.");
}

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
        // Token expired or invalid. Clear it and redirect.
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

// Websites
export const addWebsite = (websiteData) => api.post("/websites/add", websiteData);
export const deleteWebsite = (websiteId) => api.delete(`/websites/delete/${websiteId}`);

// Alerts
export const updateAlert = (alertId, status) => api.patch(`/alerts/${alertId}`, { status });

// Dashboard
export const getDashboardSummary = () => api.get("/dashboard/summary");

// Analytics
export const getAnalyticsSummary = () => api.get("/analytics/summary");

// Containers
export const getContainers = () => api.get("/containers/");
export const getContainerSummary = () => api.get("/containers/summary");
export const addContainer = (data) => api.post("/containers/", data);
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
export const getLogs = (level, search) => {
    const params = new URLSearchParams();
    if (level && level !== 'ALL') params.append('level', level);
    if (search) params.append('search', search);
    return api.get(`/logs/?${params.toString()}`);
};
export const addLog = (data) => api.post("/logs/", data);
export const clearLogs = () => api.delete("/logs/clear");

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

// Fetch Website Metrics (Uptime & Response Time)
export const fetchWebsiteMetrics = async (websiteId) => {
  try {
    const response = await api.get(`/metrics?website_id=${websiteId}&limit=10`);

    if (response.data.length > 0) {
      const validMetrics = response.data.filter(m => m.uptime !== null && !isNaN(m.uptime));  // ✅ Ensure valid metrics
      if (validMetrics.length === 0) return { uptime: 0, response_time: 0 };  // ✅ Prevent invalid calculations

      const totalUptime = validMetrics.reduce((sum, metric) => sum + metric.uptime, 0);
      const averageUptime = totalUptime / validMetrics.length;
      const averageResponseTime = validMetrics.reduce((sum, metric) => sum + metric.response_time, 0) / validMetrics.length;

      return {
        uptime: averageUptime, // ✅ Ensure valid uptime
        response_time: averageResponseTime || 0,
      };
    } else {
      return { uptime: 0, response_time: 0 };  // ✅ Default values if no data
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

export default api;

