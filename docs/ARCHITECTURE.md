# Architecture

The canonical architecture document lives at the repository root: **[ARCHITECTURE.md](../ARCHITECTURE.md)**.

It covers the ASCII system diagram, all 17 Neon Postgres tables (including Group Orders), pure-function ETA and order simulator, triple-layer prompt-injection defense (Layers A, B, C), transactional hash-bound confirmation flow (`SELECT ... FOR UPDATE`), Render Docker deployment, and UptimeRobot keep-alive strategy.
