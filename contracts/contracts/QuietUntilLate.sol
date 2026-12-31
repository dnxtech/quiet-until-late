// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { FHE, ebool, euint64, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaBscConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

/// The part of ERC-7984 this contract uses. The token moves the whole amount or nothing.
interface IConfidentialToken {
    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64);
}

/// A loan whose amounts stay encrypted while it is paid on time. Unpaid at the due time, the shortfall becomes public.
contract QuietUntilLate is ZamaBscConfig {
    enum Status {
        None,
        Offered,
        Cancelled,
        Open,
        Checking,
        Paid,
        Late,
        SettledLate
    }

    struct Loan {
        address lender;
        address borrower;
        uint64 due;
        Status status;
        uint64 publishedShortfall;
        euint64 principal;
        euint64 repayment;
        euint64 owed;
        euint64 repaid;
        euint64 shortfall;
        euint64 lateRepaid;
        ebool settled;
    }

    uint64 public constant MIN_TERM = 60;
    uint256 public constant MAX_OPEN = 8;

    IConfidentialToken public immutable token;

    uint256 public loanCount;
    /// Number of published late loans a borrower has not yet paid off.
    mapping(address => uint256) public unsettled;
    /// Sum of the published shortfalls of those loans.
    mapping(address => uint256) public unpaidOf;

    mapping(uint256 => Loan) private _loans;
    /// Accepted loans that have not been published yet, per borrower.
    mapping(address => uint256[]) private _pending;

    event Offered(uint256 indexed id, address indexed lender, address indexed borrower, uint64 due);
    event Cancelled(uint256 indexed id);
    event Accepted(uint256 indexed id);
    event Repaid(uint256 indexed id, bool late);
    event Checked(uint256 indexed id, euint64 shortfall);
    event Published(uint256 indexed id, uint64 shortfall);
    event SettleRequested(uint256 indexed id, ebool settled);
    event Settled(uint256 indexed id);
    event NotSettled(uint256 indexed id);

    error BadTerms();
    error BorrowerBlocked();
    error NotParty();
    error WrongStatus();
    error TooLate();
    error NotDue();
    error TooManyOpen();

    constructor(IConfidentialToken token_) {
        token = token_;
    }

    /// True while a borrower has an unpaid published loan, or a loan past due that nobody has checked and published.
    function isBlocked(address borrower) public view returns (bool) {
        if (unsettled[borrower] != 0) return true;
        uint256[] storage ids = _pending[borrower];
        for (uint256 i; i < ids.length; ++i) {
            if (block.timestamp >= _loans[ids[i]].due) return true;
        }
        return false;
    }

    function getLoan(uint256 id) external view returns (Loan memory) {
        return _loans[id];
    }

    function offer(
        address borrower,
        uint64 due,
        externalEuint64 encPrincipal,
        externalEuint64 encRepayment,
        bytes calldata inputProof
    ) external returns (uint256 id) {
        if (borrower == address(0) || borrower == msg.sender || due < block.timestamp + MIN_TERM) revert BadTerms();
        if (isBlocked(borrower)) revert BorrowerBlocked();

        id = ++loanCount;
        Loan storage loan = _loans[id];
        loan.lender = msg.sender;
        loan.borrower = borrower;
        loan.due = due;
        loan.status = Status.Offered;
        loan.principal = _keep(FHE.fromExternal(encPrincipal, inputProof), msg.sender, borrower);
        loan.repayment = _keep(FHE.fromExternal(encRepayment, inputProof), msg.sender, borrower);
        emit Offered(id, msg.sender, borrower, due);
    }

    function cancel(uint256 id) external {
        Loan storage loan = _loans[id];
        if (loan.status != Status.Offered) revert WrongStatus();
        if (msg.sender != loan.lender && msg.sender != loan.borrower) revert NotParty();
        loan.status = Status.Cancelled;
        emit Cancelled(id);
    }

    /// The borrower takes the loan. The lender must have made this contract an operator of its tokens.
    function accept(uint256 id) external {
        Loan storage loan = _loans[id];
        if (loan.status != Status.Offered) revert WrongStatus();
        if (msg.sender != loan.borrower) revert NotParty();
        if (block.timestamp >= loan.due) revert TooLate();
        if (isBlocked(msg.sender)) revert BorrowerBlocked();
        if (_pending[msg.sender].length >= MAX_OPEN) revert TooManyOpen();

        loan.status = Status.Open;
        _pending[msg.sender].push(id);

        address lender = loan.lender;
        euint64 moved = _pull(lender, msg.sender, loan.principal);
        // A lender without the funds moves nothing, and then nothing is owed.
        euint64 owed = FHE.select(FHE.eq(moved, loan.principal), loan.repayment, FHE.asEuint64(0));
        loan.owed = _keep(owed, lender, msg.sender);
        loan.repaid = _keep(FHE.asEuint64(0), lender, msg.sender);
        loan.lateRepaid = loan.repaid;
        emit Accepted(id);
    }

    /// Never takes more than is still owed. From the due time on, payments no longer change what gets published.
    function repay(uint256 id, externalEuint64 encAmount, bytes calldata inputProof) external {
        Loan storage loan = _loans[id];
        Status status = loan.status;
        if (status != Status.Open && status != Status.Checking && status != Status.Late) revert WrongStatus();
        if (msg.sender != loan.borrower) revert NotParty();

        bool late = block.timestamp >= loan.due;
        euint64 remaining = FHE.sub(loan.owed, loan.repaid);
        if (late) remaining = FHE.sub(remaining, loan.lateRepaid);
        euint64 amount = FHE.min(FHE.fromExternal(encAmount, inputProof), remaining);
        euint64 moved = _pull(msg.sender, loan.lender, amount);

        if (late) loan.lateRepaid = _keep(FHE.add(loan.lateRepaid, moved), loan.lender, msg.sender);
        else loan.repaid = _keep(FHE.add(loan.repaid, moved), loan.lender, msg.sender);
        emit Repaid(id, late);
    }

    /// Anyone, once the due time has passed. Makes the shortfall, and only the shortfall, publicly decryptable.
    function check(uint256 id) external {
        Loan storage loan = _loans[id];
        if (loan.status != Status.Open) revert WrongStatus();
        if (block.timestamp < loan.due) revert NotDue();

        loan.status = Status.Checking;
        euint64 shortfall = _keep(FHE.sub(loan.owed, loan.repaid), loan.lender, loan.borrower);
        loan.shortfall = shortfall;
        FHE.makePubliclyDecryptable(shortfall);
        emit Checked(id, shortfall);
    }

    /// Anyone may bring the KMS answer. The proof is tied to the stored handle.
    function publish(uint256 id, uint64 shortfall, bytes calldata decryptionProof) external {
        Loan storage loan = _loans[id];
        if (loan.status != Status.Checking) revert WrongStatus();
        _verify(euint64.unwrap(loan.shortfall), abi.encode(shortfall), decryptionProof);

        _removePending(loan.borrower, id);
        if (shortfall == 0) {
            loan.status = Status.Paid;
        } else {
            loan.status = Status.Late;
            loan.publishedShortfall = shortfall;
            unsettled[loan.borrower] += 1;
            unpaidOf[loan.borrower] += shortfall;
        }
        emit Published(id, shortfall);
    }

    /// Asks whether late payments now cover the published shortfall. Publishes only that yes or no.
    function requestSettle(uint256 id) external {
        Loan storage loan = _loans[id];
        if (loan.status != Status.Late) revert WrongStatus();
        if (msg.sender != loan.lender && msg.sender != loan.borrower) revert NotParty();
        // One question at a time: a new handle would void the proof someone is about to publish.
        if (FHE.isInitialized(loan.settled)) revert WrongStatus();
        ebool settled = FHE.ge(loan.lateRepaid, loan.shortfall);
        FHE.allowThis(settled);
        FHE.makePubliclyDecryptable(settled);
        loan.settled = settled;
        emit SettleRequested(id, settled);
    }

    function publishSettle(uint256 id, bool settled, bytes calldata decryptionProof) external {
        Loan storage loan = _loans[id];
        if (loan.status != Status.Late || !FHE.isInitialized(loan.settled)) revert WrongStatus();
        _verify(ebool.unwrap(loan.settled), abi.encode(settled), decryptionProof);

        if (!settled) {
            loan.settled = ebool.wrap(0);
            emit NotSettled(id);
            return;
        }
        loan.status = Status.SettledLate;
        unsettled[loan.borrower] -= 1;
        unpaidOf[loan.borrower] -= loan.publishedShortfall;
        emit Settled(id);
    }

    function _verify(bytes32 handle, bytes memory cleartext, bytes calldata decryptionProof) private {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = handle;
        FHE.checkSignatures(handles, cleartext, decryptionProof);
    }

    function _pull(address from, address to, euint64 amount) private returns (euint64) {
        FHE.allowTransient(amount, address(token));
        return token.confidentialTransferFrom(from, to, amount);
    }

    function _keep(euint64 value, address lender, address borrower) private returns (euint64) {
        FHE.allowThis(value);
        FHE.allow(value, lender);
        FHE.allow(value, borrower);
        return value;
    }

    function _removePending(address borrower, uint256 id) private {
        uint256[] storage ids = _pending[borrower];
        uint256 last = ids.length - 1;
        for (uint256 i; i < last; ++i) {
            if (ids[i] == id) {
                ids[i] = ids[last];
                break;
            }
        }
        ids.pop();
    }
}
