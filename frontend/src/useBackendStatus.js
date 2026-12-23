import { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

// Real backend state: { state: 'checking' | 'online' | 'offline', model }
export default function useBackendStatus() {
  const [status, setStatus] = useState({ state: 'checking', model: '' });

  useEffect(() => {
    let active = true;
    fetch(`${API}/health`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('unhealthy'))))
      .then(d => active && setStatus({ state: 'online', model: d.model || '' }))
      .catch(() => active && setStatus({ state: 'offline', model: '' }));
    return () => { active = false; };
  }, []);

  return status;
}
