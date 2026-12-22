import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import axios from 'axios';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const STAFF_TOKEN_KEY = 'staff_token';
// Kept so the control screen can reopen without network, on the train or at sea.
const STAFF_PROFILE_KEY = 'staff_profile';
export const STAFF_EVENTS_KEY = 'staff_events';

export const readStored = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};

export const writeStored = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the screen simply needs the network to reopen.
  }
};

// Secure token storage helpers
const getStoredToken = () => {
  try {
    return sessionStorage.getItem(STAFF_TOKEN_KEY) || localStorage.getItem(STAFF_TOKEN_KEY);
  } catch {
    return null;
  }
};

const storeToken = (token) => {
  try {
    sessionStorage.setItem(STAFF_TOKEN_KEY, token);
    localStorage.setItem(STAFF_TOKEN_KEY, token);
  } catch (error) {
    console.error('Failed to store staff token:', error);
  }
};

const clearStoredToken = () => {
  try {
    sessionStorage.removeItem(STAFF_TOKEN_KEY);
    localStorage.removeItem(STAFF_TOKEN_KEY);
    localStorage.removeItem(STAFF_PROFILE_KEY);
    localStorage.removeItem(STAFF_EVENTS_KEY);
  } catch (error) {
    console.error('Failed to clear staff token:', error);
  }
};

const StaffAuthContext = createContext(null);

export const StaffAuthProvider = ({ children }) => {
  const [staff, setStaff] = useState(null);
  const [token, setToken] = useState(() => getStoredToken());
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setStaff(null);
  }, []);

  const verifyToken = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    
    try {
      const response = await axios.get(`${API}/staff/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setStaff(response.data);
      writeStored(STAFF_PROFILE_KEY, response.data);
    } catch (error) {
      // Only the server may end a session: no answer means no network, and the
      // agent still has a manifest to work with.
      const saved = readStored(STAFF_PROFILE_KEY);
      const refused = error.response && [401, 403].includes(error.response.status);
      if (!refused && saved) {
        setStaff(saved);
      } else {
        logout();
      }
    } finally {
      setLoading(false);
    }
  }, [token, logout]);

  useEffect(() => {
    verifyToken();
  }, [verifyToken]);

  const login = useCallback(async (username, password) => {
    const response = await axios.post(`${API}/staff/login`, { username, password });
    const { access_token, staff: staffData } = response.data;
    
    storeToken(access_token);
    setToken(access_token);
    setStaff(staffData);
    writeStored(STAFF_PROFILE_KEY, staffData);
    
    return staffData;
  }, []);

  const getAuthHeaders = useCallback(() => ({
    Authorization: `Bearer ${token}`
  }), [token]);

  const contextValue = useMemo(() => ({
    staff,
    token,
    loading,
    login,
    logout,
    getAuthHeaders,
    isAuthenticated: !!staff
  }), [staff, token, loading, login, logout, getAuthHeaders]);

  return (
    <StaffAuthContext.Provider value={contextValue}>
      {children}
    </StaffAuthContext.Provider>
  );
};

export const useStaffAuth = () => {
  const context = useContext(StaffAuthContext);
  if (!context) {
    throw new Error('useStaffAuth must be used within StaffAuthProvider');
  }
  return context;
};
