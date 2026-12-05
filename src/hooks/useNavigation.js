import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

// the page that opened All categories ("/" or "/quiz"), so its Back link and the nav highlight match
export function useCameFrom() {
  return useLocation().state?.from ?? "/";
}

// All categories remembers which page opened it
export function useOpenCategories() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return () => navigate("/categories", { state: { from: pathname.startsWith("/quiz") ? "/quiz" : "/" } });
}

// The top search box lives in the URL (/categories?q=sci) so it survives refresh and Back.
// Typing from any other page opens All categories. It is switched off during a round.
export function useCategorySearch() {
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const [searchParams] = useSearchParams();
  const query = pathname === "/categories" ? (searchParams.get("q") ?? "") : "";
  const inRound = /^\/quiz\/[^/]+/.test(pathname);

  function setQuery(value) {
    const url = value ? `/categories?q=${encodeURIComponent(value)}` : "/categories";
    if (pathname === "/categories") navigate(url, { replace: true, state: location.state });
    else navigate(url, { state: { from: pathname.startsWith("/quiz") ? "/quiz" : "/" } });
  }

  return { query, setQuery, inRound };
}
