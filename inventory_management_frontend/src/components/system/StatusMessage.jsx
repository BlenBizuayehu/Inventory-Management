// Shared loading / empty / error states.
import './StatusMessage.css';

export const StatusMessage = ({ type = 'info', title, children, action }) => (
  <div className={`status-message status-${type}`} role={type === 'error' ? 'alert' : 'status'}>
    {type === 'loading' && <span className="status-spinner" aria-hidden="true" />}
    {title && <h3>{title}</h3>}
    {children && <p>{children}</p>}
    {action}
  </div>
);

export default StatusMessage;
