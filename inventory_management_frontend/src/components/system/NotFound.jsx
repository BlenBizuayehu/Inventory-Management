import { Link } from 'react-router-dom';
import { StatusMessage } from './StatusMessage';

const NotFound = ({ home = '/' }) => (
  <StatusMessage type="empty" title="Page not found" action={<p><Link to={home}>Go back</Link></p>}>
    The page you are looking for does not exist.
  </StatusMessage>
);

export default NotFound;
