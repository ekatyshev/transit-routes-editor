import type { ReactNode } from 'react';
import { Modal } from './parts';

const REPO = 'https://github.com/ekatyshev/tredi';
const Out = ({ to, children }: { to: string; children: ReactNode }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
);
export const About = ({ close }: { close: () => void }) => (
  <Modal title="About TREdi" onClose={close}>
    <div className="about">
      <p>
        <b>TREdi</b> is an editor for public transport routes in OpenStreetMap. It shows the routes that exist, finds
        problems in them, and helps to fix them and to add new ones.
      </p>
      <p>
        Made by Evgeny, <Out to="https://ekatyshev.com">ekatyshev.com</Out>,{' '}
        <Out to="https://www.linkedin.com/in/ekatyshev/">LinkedIn</Out>
      </p>
      <p>
        <Out to={`${REPO}/issues/new?template=problem.yml`}>Report a problem</Out>
      </p>
      <p>
        <Out to={REPO}>Source code on GitHub</Out>
      </p>
      <p>
        <small>
          Map data © <Out to="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</Out>. Satellite
          imagery by <Out to="https://wiki.openstreetmap.org/wiki/Esri">Esri</Out>.
        </small>
      </p>
    </div>
  </Modal>
);
