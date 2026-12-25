import type { ReactNode } from 'react';
import { Link, NavLink, Navigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuthorIdMe } from '../access/hooks';
import { isAuthorIdAdmin } from '../access/utils';
import { useT } from '../i18n';
import { useToolScope } from '../tibetan';

const TABS = [
  { to: '/author-identification-admin/overview', label: 'admin.nav.overview' },
  { to: '/author-identification-admin/annotators', label: 'admin.nav.annotators' },
  { to: '/author-identification-admin/tasks', label: 'admin.nav.tasks' },
  { to: '/author-identification-admin/users', label: 'admin.nav.users' },
  { to: '/author-identification-admin/duplicates', label: 'admin.nav.duplicates' },
];

/** Admin pages of Author Identification: open to its own admins (users.author_identification_role). */
export default function AdminLayout({ children }: { readonly children: ReactNode }) {
  const t = useT();
  const scope = useToolScope();
  const me = useAuthorIdMe();
  if (me.isLoading) return <div className="p-8 text-sm text-gray-500">{t('common.loading')}</div>;
  if (!isAuthorIdAdmin(me.data)) return <Navigate to="/author-identification" replace />;

  return (
    <div className={`${scope} mx-auto w-full max-w-7xl px-4 pt-6 sm:px-6 lg:px-8`}>
      <Link to="/author-identification" className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
        <ArrowLeft className="h-4 w-4" /> {t('common.toolName')}
      </Link>
      <h1 className="mt-1 text-2xl font-semibold text-gray-900">{t('admin.title')}</h1>
      {/* On a phone the tabs scroll sideways, not the page. */}
      <div className="mt-4 overflow-x-auto">
        <nav className="flex min-w-max gap-1 border-b border-gray-200">
          {TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
                  isActive ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800'
                }`
              }
            >
              {t(tab.label)}
            </NavLink>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}
