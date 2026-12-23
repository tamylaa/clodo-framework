/**
 * Vectorize Store Utilities
 * Vector database operations for semantic search and RAG applications
 * 
 * @example
 * import { VectorStore, EmbeddingHelper } from '@tamyla/clodo-framework/utilities/vectorize';
 * import { AIClient } from '@tamyla/clodo-framework/utilities/ai';
 * 
 * const ai = new AIClient(env.AI);
 * const vectors = new VectorStore(env.VECTORIZE_INDEX);
 * const helper = new EmbeddingHelper(ai);
 * 
 * // Store a document
 * const embedding = await helper.embed('Document text...');
 * await vectors.insert([{ id: 'doc-1', values: embedding, metadata: { title: 'Doc 1' } }]);
 * 
 * // Search
 * const queryEmbedding = await helper.embed('Search query');
 * const results = await vectors.query(queryEmbedding, { topK: 10 });
 */

/**
 * Vector Store wrapper for Cloudflare Vectorize
 */
export class VectorStore {
  /**
   * @param {VectorizeIndex} index - Vectorize index binding
   */
  constructor(index) {
    if (!index) {
      throw new Error('Vectorize index binding is required');
    }
    this.index = index;
  }

  /**
   * Insert vectors into the index
   * @param {Array<{id: string, values: number[], metadata?: Object}>} vectors
   * @returns {Promise<{count: number}>}
   */
  async insert(vectors) {
    const formatted = vectors.map(v => ({
      id: v.id,
      values: v.values,
      metadata: v.metadata || {}
    }));
    
    return this.index.insert(formatted);
  }

  /**
   * Upsert vectors (insert or update)
   * @param {Array<{id: string, values: number[], metadata?: Object}>} vectors
   * @returns {Promise<{count: number}>}
   */
  async upsert(vectors) {
    const formatted = vectors.map(v => ({
      id: v.id,
      values: v.values,
      metadata: v.metadata || {}
    }));
    
    return this.index.upsert(formatted);
  }

  /**
   * Query for similar vectors
   * @param {number[]} vector - Query vector
   * @param {Object} [options] - Query options
   * @param {number} [options.topK] - Number of results (default: 10)
   * @param {Object} [options.filter] - Metadata filter
   * @param {boolean} [options.returnValues] - Include vector values in response
   * @param {boolean} [options.returnMetadata] - Include metadata in response
   * @returns {Promise<{matches: Array}>}
   */
  async query(vector, options = {}) {
    return this.index.query(vector, {
      topK: options.topK || 10,
      filter: options.filter,
      returnValues: options.returnValues ?? false,
      returnMetadata: options.returnMetadata ?? true
    });
  }

  /**
   * Get vectors by IDs
   * @param {string[]} ids - Vector IDs to retrieve
   * @returns {Promise<Array>}
   */
  async getByIds(ids) {
    return this.index.getByIds(ids);
  }

  /**
   * Delete vectors by IDs
   * @param {string[]} ids - Vector IDs to delete
   * @returns {Promise<{count: number}>}
   */
  async deleteByIds(ids) {
    return this.index.deleteByIds(ids);
  }

  /**
   * Get index info
   * @returns {Promise<Object>}
   */
  async describe() {
    return this.index.describe();
  }
}

/**
 * Semantic search helper combining AI embeddings with Vectorize
 */
/** @typedef {import('../ai/client.js').AIClient} AIClient */

export class VectorSearch {
  /**
   * @param {VectorStore} vectorStore - Vector store instance
   * @param {AIClient|EmbeddingHelper} aiClient - Source of query embeddings
   */
  constructor(vectorStore, aiClient) {
    this.store = vectorStore;
    this.ai = aiClient;
  }

  /**
   * Search with natural language query
   * @param {string} query - Search query
   * @param {Object} [options] - Search options
   * @returns {Promise<Array>}
   */
  async search(query, options = {}) {
    // Generate embedding for query.
    //
    // Accept either an AIClient, whose embed() returns one row per input
    // (number[][]), or an EmbeddingHelper, whose embed() already unwraps a
    // single string to number[]. This indexed element 0 unconditionally, so
    // passing the EmbeddingHelper -- the companion class in this same module,
    // and the obvious thing to reach for -- produced a scalar, which Vectorize
    // rejects, with nothing in the chain to say why.
    const embeddings = await this.ai.embed(query);
    const queryVector = Array.isArray(embeddings[0]) ? embeddings[0] : embeddings;
    
    // Query vector store
    const results = await this.store.query(queryVector, {
      topK: options.topK || 10,
      filter: options.filter,
      returnMetadata: true
    });
    
    return results.matches.map(match => ({
      id: match.id,
      score: match.score,
      metadata: match.metadata
    }));
  }

  /**
   * Index a document
   * @param {string} id - Document ID
   * @param {string} text - Document text
   * @param {Object} metadata - Additional metadata
   */
  async indexDocument(id, text, metadata = {}) {
    const embeddings = await this.ai.embed(text);
    
    await this.store.upsert([{
      id,
      values: embeddings[0],
      metadata: {
        ...metadata,
        textPreview: text.slice(0, 200)
      }
    }]);
  }

  /**
   * Index multiple documents
   * @param {Array<{id: string, text: string, metadata?: Object}>} documents
   */
  async indexDocuments(documents) {
    // Batch embed all texts
    const texts = documents.map(d => d.text);
    const embeddings = await this.ai.embed(texts);
    
    const vectors = documents.map((doc, i) => ({
      id: doc.id,
      values: embeddings[i],
      metadata: {
        ...doc.metadata,
        textPreview: doc.text.slice(0, 200)
      }
    }));
    
    await this.store.upsert(vectors);
  }

  /**
   * Find similar documents
   * @param {string} documentId - Source document ID
   * @param {Object} [options] - Search options
   */
  async findSimilar(documentId, options = {}) {
    const [doc] = await this.store.getByIds([documentId]);
    if (!doc) return [];
    
    const results = await this.store.query(doc.values, {
      topK: (options.topK || 10) + 1, // +1 to exclude self
      filter: options.filter
    });
    
    // Filter out the source document
    return results.matches
      .filter(m => m.id !== documentId)
      .slice(0, options.topK || 10);
  }
}

/**
 * Helper for managing embeddings
 */
export class EmbeddingHelper {
  constructor(aiClient, options = {}) {
    this.ai = aiClient;
    this.model = options.model || '@cf/baai/bge-base-en-v1.5';
    this.dimensions = options.dimensions || 768;
  }

  /**
   * Generate embedding for text
   * @param {string|string[]} text - Text to embed
   * @returns {Promise<number[]|number[][]>}
   */
  async embed(text) {
    const embeddings = await this.ai.embed(text, { model: this.model });
    return Array.isArray(text) ? embeddings : embeddings[0];
  }

  /**
   * Chunk text for long documents.
   *
   * `overlap` must be smaller than `chunkSize`. With overlap >= chunkSize the
   * cursor advanced by `chunkSize - overlap <= 0` each pass, so this loop never
   * terminated: it spun allocating chunks until the runtime killed the request.
   * embedDocument() calls straight through to here, so the hang was reachable
   * from the documented path. It throws now rather than clamping, because a
   * silently corrected chunking config produces embeddings that do not match
   * what the caller asked for.
   *
   * @param {string} text - Text to chunk
   * @param {Object} [options] - Chunking options
   * @param {number} [options.chunkSize=500] - Characters per chunk, > 0
   * @param {number} [options.overlap=50] - Characters shared with the previous
   *   chunk; must be < chunkSize
   * @returns {Array<{text: string, start: number, end: number}>}
   * @throws {RangeError} when chunkSize <= 0 or overlap is outside [0, chunkSize)
   */
  chunkText(text, options = {}) {
    const chunkSize = options.chunkSize ?? 500;
    const overlap = options.overlap ?? 50;

    if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
      throw new RangeError(`chunkText: chunkSize must be a positive number, got ${chunkSize}.`);
    }
    if (!Number.isFinite(overlap) || overlap < 0 || overlap >= chunkSize) {
      throw new RangeError(
        `chunkText: overlap must be >= 0 and < chunkSize (${chunkSize}), got ${overlap}.`
      );
    }

    const chunks = [];
    if (typeof text !== 'string' || text.length === 0) return chunks;

    const stride = chunkSize - overlap; // > 0, guaranteed above
    for (let start = 0; start < text.length; start += stride) {
      const end = Math.min(start + chunkSize, text.length);
      chunks.push({ text: text.slice(start, end), start, end });
      if (end === text.length) break;
    }

    return chunks;
  }

  /**
   * Embed long document with chunking
   * @param {string} documentId - Document ID
   * @param {string} text - Document text
   * @param {Object} [options] - Options
   */
  async embedDocument(documentId, text, options = {}) {
    const chunks = this.chunkText(text, options);
    
    const vectors = await Promise.all(
      chunks.map(async (chunk, i) => {
        const embedding = await this.embed(chunk.text);
        return {
          id: `${documentId}#chunk-${i}`,
          values: embedding,
          metadata: {
            documentId,
            chunkIndex: i,
            start: chunk.start,
            end: chunk.end,
            text: chunk.text
          }
        };
      })
    );
    
    return vectors;
  }
}

export default VectorStore;
