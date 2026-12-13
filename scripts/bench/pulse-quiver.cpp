// Quad Pulse benchmark, the Quiver side (scripts/bench-pulse.mjs, docs/PERFORMANCE.md §21d). Reads the
// archive's columns and the questions the Node script wrote, answers each question with Quiver's kernels
// (compare to a selection vector under a validity bitmap, then a scalar walk over the selected rows), and
// writes each answer's changed cells, one line per question, so the Node script can check they are
// identical to the Postgres read. Prints p50/p95 in milliseconds as JSON.
//
// Build: c++ -std=c++23 -O3 -march=native pulse-quiver.cpp quiver.cpp -o pulse-quiver
// quiver.h and quiver.cpp: div0rce/quiver at c0ee255 (v0.8.0 line), `python3 tools/amalgamate/amalgamate.py --out-dir .`.
// Not vendored here: Quiver was not adopted (docs/PERFORMANCE.md §21d), so the repository carries only this file.
#include "quiver.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <vector>

namespace {
constexpr const char* kIsaNames[] = {"scalar", "neon", "avx2", "avx512"};

template <class T>
std::vector<T> take(const char*& p, std::int64_t n) {
  std::vector<T> v(static_cast<std::size_t>(n));
  std::copy_n(reinterpret_cast<const T*>(p), n, v.data());
  p += n * static_cast<std::int64_t>(sizeof(T));
  return v;
}

// Validity bitmap from a 0/1 byte column (built once, with the resident copy).
std::vector<std::uint8_t> bits(const std::vector<std::uint8_t>& flags) {
  std::vector<std::uint8_t> out(quiver::bitmap_bytes(static_cast<std::int64_t>(flags.size())), 0);
  for (std::size_t i = 0; i < flags.size(); ++i)
    if (flags[i]) out[i / 8] |= static_cast<std::uint8_t>(1u << (i % 8));
  return out;
}
}  // namespace

int main(int argc, char** argv) {
  if (argc != 3) return 2;
  std::ifstream in(argv[1], std::ios::binary);
  const std::vector<char> buf((std::istreambuf_iterator<char>(in)), {});
  const char* p = buf.data();
  const auto hdr = take<std::int64_t>(p, 4);
  const std::int64_t ne = hdr[0], np = hdr[1], nq = hdr[2], ncells = hdr[3];
  const auto e_cell = take<std::int32_t>(p, ne);
  const auto e_actor = take<std::int32_t>(p, ne);
  const auto e_at = take<std::int64_t>(p, ne);
  const auto e_held = bits(take<std::uint8_t>(p, ne));
  const auto p_cell = take<std::int32_t>(p, np);
  const auto p_owner = take<std::int32_t>(p, np);
  const auto p_at = take<std::int64_t>(p, np);
  const auto p_real = bits(take<std::uint8_t>(p, np));
  const auto qs = take<std::int64_t>(p, nq * 2);

  std::vector<std::uint32_t> esel(static_cast<std::size_t>(ne)), psel(static_cast<std::size_t>(np));
  std::vector<std::int32_t> held(static_cast<std::size_t>(ncells));
  std::vector<double> ms;
  std::vector<std::vector<std::int32_t>> answers;
  for (std::int64_t q = 0; q < nq; ++q) {
    const auto player = static_cast<std::int32_t>(qs[2 * q]);
    const std::int64_t since = qs[2 * q + 1];
    const auto t = std::chrono::steady_clock::now();
    // Who held each cell at `since`: surviving placements at or before it, in log order.
    std::fill(held.begin(), held.end(), -1);
    const auto k = quiver::compare_selvec(quiver::CompareOp::kLe, quiver::batch_view(e_at), since, quiver::BitmapView{e_held.data()}, esel.data());
    for (std::int64_t i = 0; i < k; ++i) held[e_cell[esel[i]]] = e_actor[esel[i]];
    // Cells a real player painted since, now someone else's, that this player held.
    const auto m = quiver::compare_selvec(quiver::CompareOp::kGt, quiver::batch_view(p_at), since, quiver::BitmapView{p_real.data()}, psel.data());
    std::vector<std::int32_t> out;
    for (std::int64_t i = 0; i < m; ++i) {
      const auto r = psel[i];
      if (p_owner[r] != player && held[p_cell[r]] == player) out.push_back(p_cell[r]);
    }
    std::sort(out.begin(), out.end());
    ms.push_back(std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t).count());
    answers.push_back(std::move(out));
  }
  if (FILE* f = std::fopen(argv[2], "w")) {
    for (const auto& a : answers) {
      for (std::size_t i = 0; i < a.size(); ++i) std::fprintf(f, i ? ",%d" : "%d", a[i]);
      std::fputc('\n', f);
    }
    std::fclose(f);
  }
  auto sorted = ms;
  std::sort(sorted.begin(), sorted.end());
  const auto at = [&](double f) { return sorted[std::min(sorted.size() - 1, static_cast<std::size_t>(std::max(0.0, std::ceil(sorted.size() * f) - 1)))]; };
  std::printf("{\"p50\":%.4f,\"p95\":%.4f,\"backend\":\"%s\"}\n", sorted[sorted.size() / 2], at(0.95), kIsaNames[static_cast<int>(quiver::active_isa())]);
  return 0;
}
