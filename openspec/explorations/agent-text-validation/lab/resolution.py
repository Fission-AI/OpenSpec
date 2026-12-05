"""Resolution from the recorded test counts, including regressions."""


def resolved(build_ok, f2p_pass, f2p_total, hidden_broken, regressions):
    return bool(build_ok and f2p_total > 0 and f2p_pass == f2p_total
                and hidden_broken == 0 and regressions == 0)
