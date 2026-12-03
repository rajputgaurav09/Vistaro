import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  Bell,
  CheckSquare,
  LogOut,
  Menu,
  X,
  Plus,
  ChevronDown,
  Building2,
  Store,
  Check
} from 'lucide-react';

export const Navbar = ({ currentView, setCurrentView, openNotifications, openTasks }) => {
  const { user, logout, unreadCount, switchOrganisation, addOrganisation } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [addOrgModalOpen, setAddOrgModalOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgRole, setNewOrgRole] = useState('vendor');
  const [newOrgCategory, setNewOrgCategory] = useState('AV & Sound Systems');
  const [orgError, setOrgError] = useState('');
  const [orgSubmitting, setOrgSubmitting] = useState(false);

  const handleSwitchOrg = async (orgId) => {
    setWorkspaceMenuOpen(false);
    if (orgId === user?.organisation_id) return;
    try {
      await switchOrganisation(orgId);
      setCurrentView('dashboard');
    } catch (err) {
      console.error('Failed to switch workspace:', err);
    }
  };

  const handleAddOrgSubmit = async (e) => {
    e.preventDefault();
    if (orgSubmitting) return;
    setOrgError('');
    setOrgSubmitting(true);
    try {
      await addOrganisation({
        organisationName: newOrgName.trim(),
        role: newOrgRole,
        organisationType: newOrgRole === 'vendor' ? newOrgCategory : 'Institution'
      });
      setAddOrgModalOpen(false);
      setNewOrgName('');
      setCurrentView('dashboard');
    } catch (err) {
      setOrgError(err.message || 'Could not add organisation.');
    } finally {
      setOrgSubmitting(false);
    }
  };

  const getWorkspaceTitle = () => {
    if (!user) return 'Workspace';
    if (user.role === 'institution') return 'Institution Portal';
    if (user.role === 'vendor') return 'Vendor Workspace';
    if (user.role === 'service_customer') return 'Service Portal';
    if (user.role === 'admin') return 'Admin Ops';
    return 'Workspace';
  };

  const navItems = [
    { id: 'opportunities', label: 'Find Tenders' },
    { id: 'vendors', label: 'Vendors' },
    { id: 'services', label: 'Services' },
    ...(user ? [{ id: 'dashboard', label: getWorkspaceTitle() }] : [])
  ];

  const handleNavClick = (viewId) => {
    setCurrentView(viewId);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#1F1F1F] border-b border-[#2E2E2E]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Brand Logo */}
          <div className="flex items-center gap-10">
            <button
              onClick={() => handleNavClick('home')}
              className="flex items-center gap-2.5 text-left group transition-opacity hover:opacity-90 cursor-pointer"
            >
              <span className="w-7 h-7 rounded bg-[#D8FF45] text-black font-black flex items-center justify-center text-sm tracking-tight">
                V
              </span>
              <span className="text-lg font-bold tracking-tight text-white">Vistaro</span>
            </button>

            {/* Desktop Nav Links - Restrained Editorial Style */}
            <nav className="hidden md:flex items-center gap-1">
              {navItems.map((item) => {
                const isActive = currentView === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleNavClick(item.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium tracking-wide transition-colors cursor-pointer ${
                      isActive
                        ? 'text-[#D8FF45] bg-[#2A2A2A]'
                        : 'text-zinc-400 hover:text-white hover:bg-[#262626]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right Action Icons & Auth */}
          <div className="flex items-center gap-3">
            {/* Logged-In User Controls */}
            {user ? (
              <div className="flex items-center gap-3">
                {user.role === 'institution' && (
                  <button
                    onClick={() => setCurrentView('create-opportunity')}
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#D8FF45]" />
                    <span>Publish Tender</span>
                  </button>
                )}

                <button
                  onClick={openTasks}
                  className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                  title="My Tasks & Deadlines"
                >
                  <CheckSquare className="w-4 h-4" />
                </button>

                <button
                  onClick={openNotifications}
                  className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 relative transition-colors cursor-pointer"
                  title="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 flex h-2 w-2 rounded-full bg-[#D8FF45]" />
                  )}
                </button>

                <div className="relative flex items-center gap-2.5 pl-3 border-l border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setWorkspaceMenuOpen(!workspaceMenuOpen)}
                    className="flex items-center gap-2 text-right px-2 py-1 rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                    title="Switch or add organisation workspace"
                  >
                    <div className="hidden sm:block">
                      <div className="text-xs font-medium text-white leading-tight">{user.name}</div>
                      <div className="text-[10px] text-zinc-400 truncate max-w-[140px]">
                        {user.organisation?.name || user.role}
                      </div>
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                  </button>

                  {workspaceMenuOpen && (
                    <div className="absolute right-0 top-12 w-72 rounded-xl bg-[#242424] border border-[#333333] shadow-xl p-2 z-50 space-y-1.5">
                      <div className="px-2.5 py-1.5 border-b border-[#2E2E2E]">
                        <div className="text-xs font-medium text-white truncate">{user.name}</div>
                        <div className="text-[10px] text-[#A1A1AA] truncate">{user.email}</div>
                      </div>

                      {user.memberships && user.memberships.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-2.5 pt-1 text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
                            Authorised Workspaces
                          </div>
                          {user.memberships.map((m) => {
                            const isActiveOrg = m.organisation_id === user.organisation_id;
                            const isVendorOrg = m.organisation?.type === 'vendor';
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => handleSwitchOrg(m.organisation_id)}
                                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                                  isActiveOrg ? 'bg-[#252818] text-white border border-[#515C1E]' : 'text-zinc-300 hover:bg-[#2E2E2E]'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {isVendorOrg ? (
                                    <Store className="w-3.5 h-3.5 text-[#D8FF45] shrink-0" />
                                  ) : (
                                    <Building2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                  )}
                                  <div className="truncate">
                                    <div className="font-medium truncate">{m.organisation?.name}</div>
                                    <div className="text-[10px] text-[#A1A1AA] capitalize">{m.organisation?.type}</div>
                                  </div>
                                </div>
                                {isActiveOrg && <Check className="w-3.5 h-3.5 text-[#D8FF45] shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {user.role !== 'admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setWorkspaceMenuOpen(false);
                            setNewOrgRole(user.role === 'vendor' ? 'institution' : 'vendor');
                            setOrgError('');
                            setAddOrgModalOpen(true);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#D8FF45] hover:bg-[#2E2E2E] border-t border-[#2E2E2E] pt-2.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Vendor / Institution Profile</span>
                        </button>
                      )}
                    </div>
                  )}

                  <button
                    onClick={logout}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800 transition-colors cursor-pointer"
                    title="Sign Out"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCurrentView('login')}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  Sign In
                </button>

                <button
                  onClick={() => setCurrentView('login')}
                  className="px-3.5 py-1.5 rounded-lg bg-[#D8FF45] hover:bg-[#c6f035] text-zinc-950 text-xs font-semibold tracking-wide transition-colors cursor-pointer"
                >
                  Publish a Tender
                </button>
              </div>
            )}

            {/* Mobile menu toggle */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 md:hidden cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Dropdown */}
        {mobileMenuOpen && (
          <div className="md:hidden py-3 border-t border-zinc-800 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`w-full text-left px-3 py-2 rounded-md text-xs font-medium ${
                  currentView === item.id ? 'bg-[#2A2A2A] text-[#D8FF45]' : 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
            {user?.role === 'institution' && (
              <button
                onClick={() => handleNavClick('create-opportunity')}
                className="w-full text-left px-3 py-2 rounded-md text-xs font-medium text-[#D8FF45] hover:bg-zinc-800"
              >
                Publish Tender
              </button>
            )}
          </div>
        )}
      </div>

      {addOrgModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#242424] border border-[#333333] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#2E2E2E]">
              <h3 className="text-sm font-semibold text-white">Add Organisation Workspace</h3>
              <button
                type="button"
                onClick={() => setAddOrgModalOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {orgError && (
              <div className="p-3 rounded-lg bg-[#2D1B1B] border border-[#642B2B] text-[#FCA5A5] text-xs">
                {orgError}
              </div>
            )}

            <form onSubmit={handleAddOrgSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewOrgRole('vendor')}
                  className={`p-3 rounded-lg border text-left cursor-pointer ${
                    newOrgRole === 'vendor'
                      ? 'bg-[#252818] border-[#515C1E] text-white'
                      : 'bg-[#1A1A1A] border-[#333333] text-zinc-400'
                  }`}
                >
                  <div className="font-semibold">Vendor / Supplier</div>
                  <div className="text-[10px] text-[#A1A1AA]">Bid on tenders</div>
                </button>
                <button
                  type="button"
                  onClick={() => setNewOrgRole('institution')}
                  className={`p-3 rounded-lg border text-left cursor-pointer ${
                    newOrgRole === 'institution'
                      ? 'bg-[#252818] border-[#515C1E] text-white'
                      : 'bg-[#1A1A1A] border-[#333333] text-zinc-400'
                  }`}
                >
                  <div className="font-semibold">Institution / Buyer</div>
                  <div className="text-[10px] text-[#A1A1AA]">Publish tenders</div>
                </button>
              </div>

              <div>
                <label className="block font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                  {newOrgRole === 'vendor' ? 'Business / Agency Name' : 'Institution / Organisation Name'}
                </label>
                <input
                  type="text"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder={newOrgRole === 'vendor' ? 'e.g. Apex Audio Systems' : 'e.g. Bennett University'}
                  required
                  minLength={2}
                  className="w-full border border-[#383838] bg-[#1A1A1A] text-white rounded-lg px-3.5 py-2.5 focus:border-[#D8FF45] focus:outline-none"
                />
              </div>

              {newOrgRole === 'vendor' && (
                <div>
                  <label className="block font-mono uppercase tracking-wider text-[#A1A1AA] mb-1.5">Primary Vendor Category</label>
                  <select
                    value={newOrgCategory}
                    onChange={(e) => setNewOrgCategory(e.target.value)}
                    className="w-full border border-[#383838] bg-[#1A1A1A] text-white rounded-lg px-3.5 py-2.5 focus:border-[#D8FF45] focus:outline-none"
                  >
                    <option value="AV & Sound Systems">AV & Sound Systems</option>
                    <option value="Stage & Concert Lighting">Stage & Concert Lighting</option>
                    <option value="Catering & Food Services">Catering & Food Services</option>
                    <option value="LED Display & Live Broadcasting">LED Display & Live Broadcasting</option>
                    <option value="Stage Fabrication & Venue Decor">Stage Fabrication & Venue Decor</option>
                    <option value="Merchandise & Delegate Kits">Merchandise & Delegate Kits</option>
                    <option value="Security & Logistics">Security & Logistics</option>
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOrgModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[#1A1A1A] border border-[#333333] text-zinc-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={orgSubmitting}
                  className="px-4 py-2 rounded-lg bg-[#D8FF45] hover:bg-[#c9f034] text-[#121212] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {orgSubmitting ? 'Creating...' : 'Create & Switch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </header>
  );
};
