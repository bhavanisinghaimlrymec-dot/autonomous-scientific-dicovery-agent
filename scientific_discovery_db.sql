CREATE DATABASE IF NOT EXISTS scientific_discovery_db;
USE scientific_discovery_db;

CREATE TABLE IF NOT EXISTS agent_runs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    agent_name VARCHAR(255) NOT NULL,
    task_description TEXT,
    status VARCHAR(50) DEFAULT 'pending',
    started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP NULL
);

CREATE TABLE IF NOT EXISTS research_papers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    arxiv_id VARCHAR(100) UNIQUE NOT NULL,
    title TEXT NOT NULL,
    authors TEXT,
    abstract TEXT,
    published_date DATE NULL,
    pdf_url TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS hypotheses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    paper_id INT NULL,
    hypothesis_text TEXT NOT NULL,
    status VARCHAR(50) DEFAULT 'generated',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_hypotheses_paper_id (paper_id),
    CONSTRAINT fk_hypotheses_paper
        FOREIGN KEY (paper_id) REFERENCES research_papers(id)
        ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS experiments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    hypothesis_id INT NULL,
    experiment_name VARCHAR(255) NOT NULL,
    description TEXT,
    code_reference TEXT,
    status VARCHAR(50) DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_experiments_hypothesis_id (hypothesis_id),
    CONSTRAINT fk_experiments_hypothesis
        FOREIGN KEY (hypothesis_id) REFERENCES hypotheses(id)
        ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS experiment_results (
    id INT AUTO_INCREMENT PRIMARY KEY,
    experiment_id INT NOT NULL,
    result_data TEXT,
    execution_status VARCHAR(50),
    execution_time DOUBLE,
    error_message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_experiment_results_experiment_id (experiment_id),
    CONSTRAINT fk_experiment_results_experiment
        FOREIGN KEY (experiment_id) REFERENCES experiments(id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS citations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    paper_id INT NOT NULL,
    cited_paper_id INT NULL,
    citation_text TEXT,
    INDEX idx_citations_paper_id (paper_id),
    INDEX idx_citations_cited_paper_id (cited_paper_id),
    CONSTRAINT fk_citations_paper
        FOREIGN KEY (paper_id) REFERENCES research_papers(id)
        ON DELETE CASCADE,
    CONSTRAINT fk_citations_cited_paper
        FOREIGN KEY (cited_paper_id) REFERENCES research_papers(id)
        ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS feedback (
    id INT AUTO_INCREMENT PRIMARY KEY,
    agent_run_id INT NULL,
    strategy VARCHAR(100),
    reward DOUBLE,
    feedback_data TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_feedback_agent_run_id (agent_run_id),
    CONSTRAINT fk_feedback_agent_run
        FOREIGN KEY (agent_run_id) REFERENCES agent_runs(id)
        ON DELETE SET NULL
);
