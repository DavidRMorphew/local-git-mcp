import type { ServerConfig } from "../config.js";
import type { GitService } from "../services/git-service.js";
import type { FileService } from "../services/file-service.js";
import type { SearchService } from "../services/search-service.js";

export interface ToolContext {
  config: ServerConfig;
  gitService: GitService;
  fileService: FileService;
  searchService: SearchService;
}
