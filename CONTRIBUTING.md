# Contributing to Local Git MCP Server

Thank you for considering contributing to Local Git MCP Server! This project helps developers work more efficiently with their local codebases by providing AI assistants with offline access to documentation and code.

## 🚀 Getting Started

### Prerequisites

- Node.js 20+
- Git
- TypeScript knowledge

### Development Setup

1. **Fork and Clone**

   ```bash
   git clone https://github.com/your-username/local-git-mcp.git
   cd local-git-mcp
   ```

2. **Install Dependencies**

   ```bash
   npm install
   ```

3. **Build the Project**

   ```bash
   npm run build
   ```

4. **Run in Development Mode**
   ```bash
   npm run dev
   ```

## 🛠 Development Workflow

### Project Structure

```
src/
├── config.ts              # env/CLI configuration
├── security/              # network kill switch, secret redaction
├── services/              # git subprocess, file reads, chunking,
│                          # tokenization/stemming/synonyms, BM25 + fuse engines
├── tools/                 # one module per MCP tool (5 tools)
└── index.ts               # McpServer wiring (stdio)
test/                      # vitest suite (unit + integration on a temp git repo)
eval/                      # retrieval-quality harness + case files
```

See the README's "Project structure" section for the full per-file breakdown.

### Code Style

- **TypeScript**: Use strict TypeScript with proper typing
- **ES Modules**: Project uses ESM imports/exports
- **Error Handling**: Always handle errors gracefully with meaningful messages
- **Documentation**: Comment complex logic and public APIs
- **Naming**: Use descriptive variable and function names

### Project Invariants

These are the point of the project — PRs that regress them will be declined:

- **No network**: never add code (or a dependency) that performs network I/O; the runtime guard will throw on it anyway
- **Git-visible files only**: file discovery must go through `git ls-files`; gitignored files stay invisible
- **Redaction stays on by default** for all tool output
- **Minimal dependencies**: every new package is audit surface; prefer implementing small things in-repo (that's why BM25, stemming, and synonyms are hand-rolled)

### Testing

```bash
npm run typecheck   # tsc --noEmit
npm test            # vitest — unit tests + integration against a real temp git repo
npm run eval        # retrieval-quality eval; run this when touching search
```

When contributing:

1. Add or update tests for your change (`test/`); integration tests build a real temporary git repository — extend the fixture if needed
2. If you touch search ranking, tokenization, or synonyms, run `npm run eval` and include the before/after metrics in your PR
3. For tool-facing changes, also test with a real MCP client (GitHub Copilot Chat, Claude Code, …)
4. Test edge cases like empty repositories or missing files

## 🐛 Bug Reports

When reporting bugs, please include:

- **Description**: Clear description of the issue
- **Reproduction Steps**: Step-by-step instructions to reproduce
- **Expected vs Actual**: What you expected vs what happened
- **Environment**: Node.js version, OS, repository size/type
- **Logs**: Any relevant error messages or logs

## ✨ Feature Requests

We welcome feature requests! Please include:

- **Use Case**: Why this feature would be useful
- **Description**: Detailed description of the proposed feature
- **Examples**: Mock-ups or examples if applicable
- **Implementation Ideas**: Any thoughts on implementation

## 📝 Pull Requests

### Before You Start

- Check existing issues and PRs to avoid duplication
- For large features, consider opening an issue first to discuss

### PR Process

1. **Create a Feature Branch**

   ```bash
   git checkout -b feature/your-feature-name
   ```

2. **Make Your Changes**

   - Follow the existing code style
   - Add comments for complex logic
   - Update documentation if needed

3. **Test Your Changes**

   - `npm run typecheck && npm test`
   - Build the project: `npm run build`
   - Test with real repositories
   - Verify no regressions in existing functionality

4. **Commit Your Changes**

   ```bash
   git commit -m "feat: add your feature description"
   ```

   Use conventional commit messages:

   - `feat:` for new features
   - `fix:` for bug fixes
   - `docs:` for documentation changes
   - `refactor:` for code refactoring
   - `perf:` for performance improvements

5. **Push and Create PR**
   ```bash
   git push origin feature/your-feature-name
   ```

### PR Guidelines

- **Title**: Clear, descriptive title
- **Description**: Explain what and why, not just how
- **Testing**: Describe how you tested your changes
- **Breaking Changes**: Clearly mark any breaking changes

## 🔒 Security

If you discover a security vulnerability, please follow the reporting guidance in [SECURITY.md](SECURITY.md) instead of opening a public issue with exploit details.

## 📄 License

By contributing, you agree that your contributions will be licensed under the Apache 2.0 License.

## ❓ Questions

- **General Questions**: Open a GitHub discussion
- **Bug Reports**: Open a GitHub issue
- **Feature Requests**: Open a GitHub issue with the "enhancement" label

## 🙏 Recognition

Contributors will be recognized in:

- CHANGELOG.md for their contributions
- GitHub contributors list
- Special thanks for significant contributions

Thank you for helping make Local Git MCP Server better! 🎉
