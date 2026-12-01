import {
  createRouter,
  createWebHistory,
} from "vue-router";

import LandingPage from
  "@/pages/LandingPage.vue";

import TryEditorPage from
  "@/pages/TryEditorPage.vue";

import RecordsPage from
  "@/pages/RecordsPage.vue";

import EditorPage from
  "@/pages/EditorPage.vue";

import NewRecordPage from
  "@/pages/NewRecordPage.vue";

import Patch2VulnBatchesPage from
  "@/pages/Patch2VulnBatchesPage.vue";

import Patch2VulnBatchPage from
  "@/pages/Patch2VulnBatchPage.vue";

import TwoFactorSetupPage from
  "@/pages/TwoFactorSetupPage.vue";

import LoginPage from
  "@/pages/LoginPage.vue";

import RegisterPage from
  "@/pages/RegisterPage.vue";

import CnaCredentialsPage from
  "@/pages/CnaCredentialsPage.vue";

import AccountPage from
  "@/pages/AccountPage.vue";

import InvitePage from
  "@/pages/InvitePage.vue";

import OrganisationPage from
  "@/pages/OrganisationPage.vue";

import AdminOrganisationsPage from
  "@/pages/AdminOrganisationsPage.vue";

import AdminUsersPage from
  "@/pages/AdminUsersPage.vue";

import { useAuthStore } from "@/stores/auth";

export const router = createRouter({
  history: createWebHistory(
    import.meta.env.BASE_URL,
  ),

  routes: [
    {
      path: "/",
      name: "landing",
      component: LandingPage,
      meta: { public: true },
    },
    {
      path: "/try",
      name: "try",
      component: TryEditorPage,
      meta: { public: true },
    },
    {
      path: "/records",
      name: "records",
      component: RecordsPage,
    },
    {
      path: "/login",
      name: "login",
      component: LoginPage,
      meta: { public: true, guestOnly: true },
    },
    {
      path: "/register",
      name: "register",
      component: RegisterPage,
      meta: { public: true, guestOnly: true },
    },
    {
      path: "/cna-credentials",
      name: "cna-credentials",
      component: CnaCredentialsPage,
    },
    {
      path: "/admin/users",
      name: "admin-users",
      component: AdminUsersPage,
      meta: { adminOnly: true },
    },
    {
      // Your own account: password, deletion.
      path: "/account",
      name: "account",
      component: AccountPage,
    },
    {
      // Required first when [server] two_factor is on (see the guard).
      path: "/two-factor",
      name: "two-factor",
      component: TwoFactorSetupPage,
    },
    {
      // The current organisation, for its admins.
      path: "/organisation",
      name: "organisation",
      component: OrganisationPage,
    },
    {
      // Where invitation links lead; works logged in or out.
      path: "/invite/:token",
      name: "invite",
      component: InvitePage,
      meta: { public: true },
    },
    {
      path: "/admin/organisations",
      name: "admin-organisations",
      component: AdminOrganisationsPage,
      meta: { adminOnly: true },
    },
    {
      path: "/patch2vuln",
      name: "patch2vuln-batches",
      component: Patch2VulnBatchesPage,
    },
    {
      path: "/patch2vuln/:batchId(\\d+)",
      name: "patch2vuln-batch",
      component: Patch2VulnBatchPage,
    },
    {
      path: "/editor/new",
      name: "editor-new",
      component: NewRecordPage,
    },
    {
      path: "/editor/:recordId",
      name: "editor",
      component: EditorPage,
      props: false,
    },
  ],
});

router.beforeEach(async (to) => {
  // github pages mode
  const isGithubPages =
    import.meta.env.MODE === "github-pages";

  if (isGithubPages) {
    const allowedRoutes = ["landing", "try"];

    if (
      typeof to.name !== "string" ||
      !allowedRoutes.includes(to.name)
    ) {
      return { name: "try" };
    }

    return true;
  }

  const auth = useAuthStore();

  if (!auth.initialized) {
    try {
      await auth.fetchMe();
    } catch {
      // auth.loadError: App.vue shows it in place of the page.
    }
  }

  // Not "logged out": don't send the visitor to the landing or login page
  // of what may well be a local deployment.
  if (auth.loadError && !auth.isAuthenticated) {
    return true;
  }

  if (auth.isLocalMode && to.name === "landing") {
    return { name: "records" };
  }

  if (!to.meta.public && !auth.isAuthenticated) {
    return {
      name: "login",
      query: { redirect: to.fullPath },
    };
  }

  // Only login/register bounce an already-authenticated visitor away —
  // the landing page and the sandbox editor are public for everyone,
  // logged in or not, unlike login/register which stop making sense
  // once you're already signed in.
  if (to.meta.guestOnly && auth.isAuthenticated) {
    return { name: "records" };
  }

  if (auth.needsTwoFactorSetup && !to.meta.public && to.name !== "two-factor") {
    return { name: "two-factor" };
  }

  if (to.meta.adminOnly && !auth.currentUser?.isAdmin) {
    return { name: "records" };
  }

  return true;
});
