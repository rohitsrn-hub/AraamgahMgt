import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { API } from "@/App";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { DayPicker } from "react-day-picker";
import "react-day-picker/dist/style.css";
import { generateCheckoutReceipt, generateRefundsPDF, generateBookingSlips } from "@/utils/pdfUtils";
import FeedbackForm from "@/components/FeedbackForm";
import RoomSegmentSelector from "@/components/RoomSegmentSelector";
import { 
  Plus, 
  CalendarCheck, 
  SignIn, 
  SignOut, 
  X,
  MagnifyingGlass,
  CalendarBlank,
  User,
  Phone,
  Bed,
  CurrencyInr,
  SpinnerGap,
  CheckSquare,
  Bank,
  ArrowCounterClockwise,
  ArrowsClockwise,
  FilePdf,
  UserPlus,
  Trash,
  WarningCircle,
  NotePencil,
  Pencil,
  CheckCircle,
  ArrowsOut,
  ArrowRight,
  Warning,
  ClockCounterClockwise,
  Package,
} from "@phosphor-icons/react";
import { format, parseISO } from "date-fns";
import { useLocation, useNavigate } from "react-router-dom";
import { fmtINR, istTodayStr } from "@/utils/formatters";
import { getRoomRate } from "@/utils/rateUtils";

// Indian mobile phone validation
const validateIndianPhone = (phone) => {
  const cleaned = phone.replace(/\s+/g, "").replace(/^\+91/, "");
  return /^[6-9]\d{9}$/.test(cleaned);
};

const formatIndianPhone = (value) => {
  let digits = value.replace(/[^\d]/g, "");
  if (digits.startsWith("91") && digits.length > 10) digits = digits.slice(2);
  digits = digits.slice(0, 10);
  if (digits.length <= 5) return digits;
  return digits.slice(0, 5) + " " + digits.slice(5);
};

// IFSC Code validation (11 characters: 4 letters + 0 + 6 alphanumeric)
const validateIFSC = (ifsc) => {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc);
};

// Force uppercase for ID fields
const toUpperCase = (value) => {
  return value.toUpperCase();
};

export default function Bookings() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth(); // Get current user for role-based permissions
  const isViewer = user?.role === 'viewer'; // Check if user is viewer

  const [bookings, setBookings] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [availableRooms, setAvailableRooms] = useState([]);
  const [staff, setStaff] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [staleConfirmed, setStaleConfirmed] = useState([]);
  const [staleBannerOpen, setStaleBannerOpen] = useState(true);
  const [overdueCheckouts, setOverdueCheckouts] = useState([]);   // checked in, planned check-out date passed, not checked out
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loadingRooms, setLoadingRooms] = useState(false);

  // Controlled popover open states for date pickers
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkOutOpen, setCheckOutOpen] = useState(false);

  // Dialog states
  const [showNewBooking, setShowNewBooking] = useState(false);
  const [showCheckIn, setShowCheckIn] = useState(false);
  const [showCheckOut, setShowCheckOut] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [refundInfo, setRefundInfo] = useState(null);
  const [checkoutQuote, setCheckoutQuote] = useState(null);       // the server's bill for the check-out screen
  const [checkoutQuoteError, setCheckoutQuoteError] = useState(false);
  // Set when the recalculated check-in total differs from what the booking
  // was originally quoted at (e.g. a scheduled rate change took effect
  // between booking and check-in) — holds what's needed to actually submit
  // once staff confirms the new amount.
  const [rateChangeConfirm, setRateChangeConfirm] = useState(null);
  const [showPendingRefunds, setShowPendingRefunds] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [pendingCheckoutBooking, setPendingCheckoutBooking] = useState(null);
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [createdBookingData, setCreatedBookingData] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [bookingToDelete, setBookingToDelete] = useState(null);
  const [showAmend, setShowAmend] = useState(false);
  const [amendBooking, setAmendBooking] = useState(null);
  const [amendForm, setAmendForm] = useState({
    check_in_date: null,
    check_out_date: null,
    room_ids: [],
    num_rooms: 1,
    total_members: 1,
    member_ages: [0],
    additional_advance: 0,
    payment_mode: "",
    payment_id: "",
    bank_name: "",
    bank_ifsc: "",
    bank_account: "",
    upi_id: "",
    upi_phone: "",
    amendment_reason: ""
  });
  const [availableRoomsForAmend, setAvailableRoomsForAmend] = useState([]);
  const [loadingRoomsForAmend, setLoadingRoomsForAmend] = useState(false);
  const [amendCheckInOpen, setAmendCheckInOpen] = useState(false);
  const [amendCheckOutOpen, setAmendCheckOutOpen] = useState(false);

  // Guest History
  const [showGuestHistory, setShowGuestHistory] = useState(false);
  const [guestHistorySearch, setGuestHistorySearch] = useState({ phone: "" });
  const [guestHistoryData, setGuestHistoryData] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // 4-night booking confirmation
  const [showNightConfirmation, setShowNightConfirmation] = useState(false);
  const [pendingBookingData, setPendingBookingData] = useState(null);

  // Bulk booking slip generation
  const [selectedBookingIds, setSelectedBookingIds] = useState([]);
  const [showBulkActions, setShowBulkActions] = useState(false);

  // Pending refunds
  const [pendingRefunds, setPendingRefunds] = useState([]);
  const [refundAction, setRefundAction] = useState(null);
  const [refundForm, setRefundForm] = useState({ transaction_ref: "", refund_date: "", notes: "" });

  // Form state
  // Once staff type the advance actually received, the default (₹400 x rooms) must never
  // overwrite it. It used to be reset whenever the dates or rooms changed, which is how a
  // ₹600 advance was saved as ₹400 (BK1170, Sep 2026).
  const [advanceTouched, setAdvanceTouched] = useState(false);
  const [bookingForm, setBookingForm] = useState({
    guest_name: "",
    guest_contact: "",
    is_org: false,         // NEW: Organization/Non-Org classification
    org_color: "",         // NEW: Color category (only for Org guests)
    num_rooms: 1,
    room_ids: [],
    room_segments: null,   // NEW: Mix & Match room segments
    has_room_changes: false, // NEW: Flag for segmented bookings
    check_in_date: null,
    check_out_date: null,
    advance_paid: 0,
    payment_mode: "",
    payment_id: "",
    bank_name: "",
    bank_ifsc: "",
    bank_account: "",
    upi_id: "",        // NEW: UPI ID for refunds
    upi_phone: "",     // NEW: UPI Phone for refunds
    total_members: 1,  // NEW: Total number of members including guest
    member_ages: [0]   // NEW: Array of ages for all members (default 1 member)
  });
  
  // NEW: State for Mix & Match room selection
  const [showRoomSegmentSelector, setShowRoomSegmentSelector] = useState(false);
  const [useSegmentedBooking, setUseSegmentedBooking] = useState(false);

  const [actionForm, setActionForm] = useState({
    staff_id: "",
    notes: "",
    final_payment: 0,
    payment_mode: "",
    payment_id: "",  // Transaction/receipt ID
    reason: "",
    refund_amount: 0,
    extra_beds: 0,
    extra_beds_checkout: 0,  // Extra beds used at checkout
    extra_bed_days: 0,        // Days extra beds were used
    // Payment details
    card_last4: "",
    card_type: "",
    upi_id: "",
    upi_phone: "",
    bank_name: "",
    bank_ifsc: "",
    bank_account: "",
    // Check-in personal details
    guest_contact: "",
    guest_age: "",
    guest_sex: "",
    guest_address: "",
    org_color: "",  // Organization color (filled at check-in/checkout if Org guest)
    bank_name: "",
    bank_ifsc: "",
    bank_account: "",
    upi_id: "",
    upi_phone: "",
    family_members: [],
    alt_contacts: [],
    toiletry_kits_qty: 0,
    toiletry_kits_item_id: "",
  });

  const [phoneError, setPhoneError] = useState("");
  const [bookingPhoneError, setBookingPhoneError] = useState("");
  const [bookingIfscError, setBookingIfscError] = useState("");
  const [checkinIfscError, setCheckinIfscError] = useState("");
  const [upiPhoneError, setUpiPhoneError] = useState("");
  const [checkinUpiPhoneError, setCheckinUpiPhoneError] = useState("");
  const [altContactErrors, setAltContactErrors] = useState([]);
  
  // Room-Guest Mapping for new pricing logic
  const [roomGuestMapping, setRoomGuestMapping] = useState([]);
  
  // P2: Room modification during check-in
  const [showRoomModification, setShowRoomModification] = useState(false);
  const [availableRoomsForCheckIn, setAvailableRoomsForCheckIn] = useState([]);
  const [modifiedRoomIds, setModifiedRoomIds] = useState([]);

  // Toiletry kits at check-in
  const [toiletryItems, setToiletryItems] = useState([]);

  // Stay Extension
  const [showExtendDialog, setShowExtendDialog] = useState(false);
  const [extendNewCheckOut, setExtendNewCheckOut] = useState("");
  const [extensionPlan, setExtensionPlan] = useState(null);
  const [extensionPlanLoading, setExtensionPlanLoading] = useState(false);
  const [showExtensionConfirm, setShowExtensionConfirm] = useState(false);
  const [extensionConfirmLoading, setExtensionConfirmLoading] = useState(false);

  // URL-based action handler (from Dashboard quick actions)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const action = params.get('action');
    const bookingId = params.get('bookingId');
    
    if (!action) return;
    
    // Clear URL params after reading them to prevent re-triggering
    const clearParams = () => {
      navigate('/app/bookings', { replace: true });
    };
    
    if (action === 'new') {
      setShowNewBooking(true);
      clearParams();
    } else if (action === 'pending-refunds') {
      fetchPendingRefunds();
      setShowPendingRefunds(true);
      clearParams();
    } else if (action === 'checkin') {
      // Only process if bookings are loaded
      if (bookings.length === 0) return;
      
      // If bookingId is provided, find and open that specific booking
      if (bookingId) {
        const targetBooking = bookings.find(b => b.id === bookingId);
        if (targetBooking) {
          if (targetBooking.status === 'confirmed') {
            openCheckInDialog(targetBooking);
            clearParams();
          } else {
            toast.error(`Booking cannot be checked in (status: ${targetBooking.status})`);
            clearParams();
          }
        } else {
          toast.error("Booking not found");
          clearParams();
        }
      } else {
        // Fallback: Find first confirmed booking
        const confirmedBooking = bookings.find(b => b.status === 'confirmed');
        if (confirmedBooking) {
          openCheckInDialog(confirmedBooking);
          clearParams();
        } else {
          toast.info("No confirmed bookings available for check-in");
          clearParams();
        }
      }
    } else if (action === 'checkout') {
      // Only process if bookings are loaded
      if (bookings.length === 0) return;
      
      // If bookingId is provided, find and open that specific booking
      if (bookingId) {
        const targetBooking = bookings.find(b => b.id === bookingId);
        if (targetBooking) {
          if (targetBooking.status === 'checked_in') {
            openCheckOutDialog(targetBooking);
            clearParams();
          } else {
            toast.error(`Booking cannot be checked out (status: ${targetBooking.status})`);
            clearParams();
          }
        } else {
          toast.error("Booking not found");
          clearParams();
        }
      } else {
        // Fallback: Find first checked-in booking
        const checkedInBooking = bookings.find(b => b.status === 'checked_in');
        if (checkedInBooking) {
          openCheckOutDialog(checkedInBooking);
          clearParams();
        } else {
          toast.info("No checked-in bookings available for check-out");
          clearParams();
        }
      }
    } else if (action === 'cancel') {
      // Only process if bookings are loaded
      if (bookings.length === 0) return;
      
      // If bookingId is provided, find and open that specific booking
      if (bookingId) {
        const targetBooking = bookings.find(b => b.id === bookingId);
        if (targetBooking) {
          if (targetBooking.status === 'confirmed') {
            openCancelDialog(targetBooking);
            clearParams();
          } else {
            toast.error(targetBooking.status === 'checked_in'
              ? "A guest who has checked in cannot be cancelled — use Check Out. To undo a booking made by mistake, ask an administrator to delete it."
              : `Booking cannot be cancelled (status: ${targetBooking.status})`);
            clearParams();
          }
        } else {
          toast.error("Booking not found");
          clearParams();
        }
      } else {
        // Fallback: Find first cancelable booking
        const cancelableBooking = bookings.find(b => b.status === 'confirmed');
        if (cancelableBooking) {
          openCancelDialog(cancelableBooking);
          clearParams();
        } else {
          toast.info("No bookings available for cancellation");
          clearParams();
        }
      }
    }
  }, [location.search, bookings, navigate]);

  const fetchData = useCallback(async () => {
    try {
      const [bookingsRes, roomsRes, staffRes, settingsRes] = await Promise.all([
        axios.get(`${API}/bookings`),
        axios.get(`${API}/rooms`),
        axios.get(`${API}/staff`),
        axios.get(`${API}/settings`)
      ]);
      setBookings(bookingsRes.data);
      setRooms(roomsRes.data);
      setStaff(staffRes.data);
      setSettings(settingsRes.data);
      if (settingsRes.data?.default_advance_amount) {
        setBookingForm(prev => ({
          ...prev,
          advance_paid: settingsRes.data.default_advance_amount
        }));
      }
    } catch (error) {
      console.error("Error fetching data:", error);
      toast.error("Failed to load data");
    } finally {
      setLoading(false);
    }
  }, []);

  // Confirmed bookings whose checkout date has already passed with no actual
  // check-in ever recorded — surfaced as a standing banner so staff see it on
  // every visit instead of it only turning up during an audit.
  const fetchStaleConfirmed = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/bookings/stale-confirmed`);
      setStaleConfirmed(res.data.bookings || []);
    } catch (error) {
      // This check failing SILENTLY is exactly how the "needs attention"
      // banner stayed broken for weeks without anyone knowing. Say so —
      // once (fixed id), not on every refresh.
      console.error("Error fetching stale confirmed bookings:", error);
      toast.warning("Could not check for old bookings that were never checked in. The \"needs attention\" list may be incomplete.", { id: "stale-confirmed-failed" });
    }
  }, []);

  // Guests still "Checked In" after their planned check-out date. Usually staff forgot to process
  // the check-out; sometimes the guest stayed on (Extend). Shown on every visit until resolved.
  const fetchOverdueCheckouts = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/bookings/overdue-checkout`);
      setOverdueCheckouts(res.data.bookings || []);
    } catch (error) {
      console.error("Error fetching overdue check-outs:", error);
      toast.warning("Could not check for guests who have not checked out on time. The reminder list may be incomplete.", { id: "overdue-checkout-failed" });
    }
  }, []);

  const handleMarkDeparted = async (bk) => {
    const input = window.prompt(
      `Confirm ${bk.guest_name} (${bk.booking_number}) actually departed on (YYYY-MM-DD):`,
      bk.check_out_date
    );
    if (!input) return;
    try {
      await axios.post(`${API}/bookings/${bk.id}/close-stale`, {
        staff_id: user?.id || user?.username || "unknown",
        actual_checkout_date: input,
      });
      toast.success(`${bk.booking_number} closed out`);
      fetchStaleConfirmed();
      fetchOverdueCheckouts();
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to close out booking");
    }
  };

  const fetchPendingRefunds = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/refunds`, { params: { status: "pending" } });
      setPendingRefunds(res.data);
    } catch (error) {
      toast.error("Failed to load pending refunds");
    }
  }, []);

  useEffect(() => {
    if (settings?.default_advance_amount && bookingForm.check_in_date && !advanceTouched) {
      // Check if same-day booking
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const checkInDate = new Date(bookingForm.check_in_date);
      checkInDate.setHours(0, 0, 0, 0);
      
      const isSameDay = checkInDate.getTime() === today.getTime();
      const newAdvance = isSameDay ? 0 : settings.default_advance_amount * bookingForm.num_rooms;
      
      // Only update if advance amount actually needs to change
      if (bookingForm.advance_paid !== newAdvance) {
        setBookingForm(prev => ({
          ...prev,
          advance_paid: newAdvance
        }));
      }
    }
  }, [bookingForm.num_rooms, bookingForm.check_in_date, settings?.default_advance_amount, advanceTouched]);

  useEffect(() => {
    setBookingForm(prev => ({ ...prev, room_ids: [] }));
  }, [bookingForm.num_rooms]);

  const fetchAvailableRooms = useCallback(async (checkIn, checkOut) => {
    if (!checkIn || !checkOut) { setAvailableRooms([]); return; }
    setLoadingRooms(true);
    try {
      const response = await axios.get(`${API}/dashboard/room-availability`, {
        params: {
          check_in_date: format(checkIn, "yyyy-MM-dd"),
          check_out_date: format(checkOut, "yyyy-MM-dd")
        }
      });
      setAvailableRooms(response.data.available_rooms || []);
    } catch (error) {
      toast.error("Failed to check room availability");
      setAvailableRooms([]);
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (bookingForm.check_in_date && bookingForm.check_out_date) {
      fetchAvailableRooms(bookingForm.check_in_date, bookingForm.check_out_date);
      setBookingForm(prev => ({ ...prev, room_ids: [] }));
    }
  }, [bookingForm.check_in_date, bookingForm.check_out_date, fetchAvailableRooms]);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => { fetchStaleConfirmed(); }, [fetchStaleConfirmed]);
  useEffect(() => { fetchOverdueCheckouts(); }, [fetchOverdueCheckouts]);

  const filteredBookings = bookings.filter(booking => {
    const roomNums = (booking.room_numbers || [booking.room_number || ""]).join(", ");
    const matchesSearch =
      booking.guest_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      booking.booking_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
      roomNums.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === "all" || booking.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const getRoomDisplay = (booking) => {
    if (booking.room_numbers?.length > 0) return booking.room_numbers.join(", ");
    return booking.room_number || "N/A";
  };

  const getRoomCategories = (booking) => {
    if (booking.room_categories?.length > 0) {
      return [...new Set(booking.room_categories)].join(", ");
    }
    return booking.room_category || "";
  };

  const resetBookingForm = () => {
    setBookingForm({
      guest_name: "",
      guest_contact: "",
      is_org: false,
      org_color: "",
      num_rooms: 1,
      room_ids: [],
      check_in_date: null,
      check_out_date: null,
      advance_paid: settings?.default_advance_amount || 400,
      payment_mode: "",
      payment_id: "",
      bank_name: "",
      bank_ifsc: "",
      bank_account: ""
    });
    setAvailableRooms([]);
    setBookingPhoneError("");
    setAdvanceTouched(false);
  };

  const toggleRoomSelection = (roomId) => {
    setBookingForm(prev => {
      const currentIds = prev.room_ids || [];
      if (currentIds.includes(roomId)) {
        return { ...prev, room_ids: currentIds.filter(id => id !== roomId) };
      } else {
        if (currentIds.length < prev.num_rooms) {
          return { ...prev, room_ids: [...currentIds, roomId] };
        } else {
          toast.error(`You can only select ${prev.num_rooms} room(s)`);
          return prev;
        }
      }
    });
  };

  // Check if required payment details are filled based on mode
  const isPaymentDetailsFilled = () => {
    const m = bookingForm.payment_mode;
    if (m === "cash") return !!bookingForm.payment_id;
    if (m === "upi") return !!(bookingForm.upi_id || bookingForm.payment_id);
    if (m === "bank_transfer") return !!(bookingForm.bank_name && bookingForm.bank_account);
    if (m === "card") return !!bookingForm.payment_id;
    return false;
  };

  const handleCreateBooking = async () => {
    // Guest Name validation
    if (!bookingForm.guest_name || bookingForm.guest_name.trim().length < 2) {
      toast.error("Guest name is required (minimum 2 characters)");
      return;
    }
    if (bookingForm.guest_name.length > 100) {
      toast.error("Guest name cannot exceed 100 characters");
      return;
    }
    
    // Phone number validation (if provided)
    if (bookingForm.guest_contact) {
      const cleanPhone = bookingForm.guest_contact.replace(/\s/g, "");
      if (!validateIndianPhone(cleanPhone)) {
        toast.error("Enter valid 10-digit Indian mobile number");
        return;
      }
    }
    
    // Date and room validation
    if (!bookingForm.check_in_date || !bookingForm.check_out_date) {
      toast.error("Please select check-in and check-out dates");
      return;
    }
    
    // P3: Check-in date must be today or future (unless migration mode enabled)
    const migrationMode = localStorage.getItem("migration_mode") === "true";
    if (!migrationMode) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const checkInDate = new Date(bookingForm.check_in_date);
      checkInDate.setHours(0, 0, 0, 0);
      if (checkInDate < today) {
        toast.error("Check-in date must be today or a future date");
        return;
      }
    }
    
    // Check-out must be after check-in
    if (bookingForm.check_out_date <= bookingForm.check_in_date) {
      toast.error("Check-out date must be after check-in date");
      return;
    }
    
    // Room validation - support both traditional and segmented bookings
    const isSegmented = useSegmentedBooking && bookingForm.room_segments;
    if (!isSegmented) {
      // Traditional booking validation
      if (bookingForm.room_ids.length === 0) {
        toast.error("Please select at least one room");
        return;
      }
      if (bookingForm.room_ids.length !== bookingForm.num_rooms) {
        toast.error(`Please select exactly ${bookingForm.num_rooms} room(s)`);
        return;
      }
    } else {
      // Segmented booking validation
      if (!bookingForm.room_segments || bookingForm.room_segments.length === 0) {
        toast.error("Please configure room segments");
        return;
      }
    }
    
    // Advance amount validation
    if (bookingForm.advance_paid < 0) {
      toast.error("Advance amount cannot be negative");
      return;
    }
    
    // Payment validation - only if advance is greater than 0
    if (bookingForm.advance_paid > 0) {
      if (!bookingForm.payment_mode) {
        toast.error("Please select payment mode");
        return;
      }
      if (!isPaymentDetailsFilled()) {
        toast.error("Please fill in the required payment details");
        return;
      }
    }

    // Calculate number of nights
    const checkIn = new Date(bookingForm.check_in_date);
    const checkOut = new Date(bookingForm.check_out_date);
    const nights = Math.ceil((checkOut - checkIn) / (1000 * 60 * 60 * 24));

    // Check if booking is more than 4 nights
    if (nights > 4) {
      // Store booking data and show confirmation dialog
      setPendingBookingData(bookingForm);
      setShowNightConfirmation(true);
      return;
    }

    // Proceed with booking
    await executeBooking();
  };

  // Administrator: a negotiated per-night rate for this booking (e.g. a bulk booking). The server
  // re-prices the booking; every bill and report then uses it.
  const handleSpecialRate = async (booking) => {
    const cur = booking.special_rates || {};
    const fmt = (c) => (cur[c] ? `${cur[c].room_rent}+${cur[c].license_fee}` : "");
    const input = window.prompt(
      `Special rate for ${booking.booking_number}, per room per night, as room rent + licence fee.\n` +
      "Format: Cat I, Cat II   e.g.  470+30, 385+15   (leave a category empty to use the normal rate).\n" +
      "Clear everything to remove the special rate.",
      [fmt("Cat I"), fmt("Cat II")].filter(Boolean).length ? `${fmt("Cat I")}, ${fmt("Cat II")}` : ""
    );
    if (input === null) return;
    const parts = input.split(",").map((x) => x.trim());
    const body = {};
    const parse = (txt, key) => {
      if (!txt) return true;
      const m = txt.match(/^(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)$/);
      if (!m) return false;
      body[`${key}_room_rent`] = Number(m[1]);
      body[`${key}_license_fee`] = Number(m[2]);
      return true;
    };
    if (!parse(parts[0], "cat_i") || !parse(parts[1], "cat_ii")) {
      toast.error("Use the form  rent+licence, rent+licence  e.g. 470+30, 385+15");
      return;
    }
    if (Object.keys(body).length) {
      const reason = window.prompt("Reason for the special rate (e.g. bulk booking, 17 JAT group):", booking.special_rate_reason || "");
      if (reason === null) return;
      body.reason = reason;
    }
    try {
      const res = await axios.post(`${API}/bookings/${booking.id}/special-rate`, body);
      toast.success(`${booking.booking_number}: total is now ${fmtINR(res.data.total_amount, 0)}`);
      fetchData();
    } catch (error) {
      const d = error.response?.data?.detail;
      toast.error((d && typeof d === "object" ? d.message : d) || "Could not set the special rate");
    }
  };

  const executeBooking = async () => {
    const formData = pendingBookingData || bookingForm;
    // A booking dated in the past is almost always a wrong month or year (BK1293 was saved for
    // 14 Oct instead of 14 Nov, then billed 35 nights and cancelled). Make staff confirm.
    if (formData.check_in_date) {
      const ci = format(formData.check_in_date, "yyyy-MM-dd");
      if (ci < istTodayStr() && !window.confirm(
        `The check-in date ${format(formData.check_in_date, "dd/MM/yyyy")} is in the PAST.\n\n` +
        "Press OK only if this really is a past stay being entered late. Otherwise press Cancel and correct the month or year."
      )) return;
    }
    // Most month-end disputes were Org guests saved as Non-Org at booking (billed ₹100-200 a
    // night more). Make staff confirm.
    if (!formData.is_org && !window.confirm(
      "This booking is being saved as NON-ORG (Non-Org rates apply).\n\n" +
      "Press OK only if the guest is NOT an Organization member. If the guest is Org, press Cancel and tick Organization."
    )) return;
    
    try {
      // Format phone number with +91 prefix if provided
      const formattedPhone = formData.guest_contact
        ? "+91 " + formData.guest_contact.replace(/\s/g, "").replace(/^\+91/, "")
        : undefined;

      const payload = {
        guest_name: formData.guest_name,
        guest_contact: formattedPhone,
        is_org: formData.is_org || false,
        org_color: formData.org_color || null,
        aadhaar_number: formData.aadhaar_number,
        room_ids: formData.room_ids,
        room_segments: formData.room_segments || null,  // NEW: Mix & Match support
        num_rooms: formData.num_rooms,
        check_in_date: format(formData.check_in_date, "yyyy-MM-dd"),
        check_out_date: format(formData.check_out_date, "yyyy-MM-dd"),
        advance_paid: formData.advance_paid,
        payment_mode: formData.payment_mode,
        payment_id: formData.payment_id,
        bank_name: formData.bank_name,
        bank_ifsc: formData.bank_ifsc,
        bank_account: formData.bank_account,
        upi_id: formData.upi_id,
        upi_phone: formData.upi_phone,
        total_members: formData.total_members,
        member_ages: formData.member_ages
      };
      const response = await axios.post(`${API}/bookings`, payload);
      const createdBooking = response.data;

      toast.success(`Booking created for ${formData.num_rooms} room(s)!`);

      // A backdated entry (Migration Mode) whose whole stay is already in the
      // past is exactly how a booking gets stuck at "confirmed" forever if no
      // one follows through — this is the pattern behind BK0943 and others
      // found in the Aug 2026 reconciliation. Nudge right when it happens.
      const todayStr = format(new Date(), "yyyy-MM-dd");
      if (payload.check_out_date < todayStr) {
        toast.warning(
          "This is a backdated entry for a stay that's already over — please also process Check-In and Check-Out for it now, or it will stay stuck as \"Confirmed\" and can throw off occupancy reports.",
          { duration: 10000 }
        );
      }

      setShowNewBooking(false);
      setShowNightConfirmation(false);
      setPendingBookingData(null);
      
      // Clear URL parameters to prevent auto-reopen
      window.history.replaceState({}, '', '/app/bookings');
      
      // Show WhatsApp message modal with booking details
      setCreatedBookingData(createdBooking);
      setShowWhatsAppModal(true);
      
      resetBookingForm();
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to create booking");
    }
  };

  const resetActionForm = () => {
    setActionForm({
      staff_id: "", notes: "", final_payment: 0, payment_mode: "", reason: "", refund_amount: 0, extra_beds: 0,
      guest_contact: "", guest_age: "", guest_sex: "", guest_address: "", org_color: "",
      bank_name: "", bank_ifsc: "", bank_account: "", upi_id: "", upi_phone: "", family_members: [], alt_contacts: [],
      toiletry_kits_qty: 0, toiletry_kits_item_id: "",
    });
    setAltContactErrors([]);
  };

  const handleCheckinPhoneChange = (value) => {
    const formatted = formatIndianPhone(value);
    setActionForm(prev => ({ ...prev, guest_contact: formatted }));
    if (formatted.replace(/\s/g, "").length >= 10) {
      setPhoneError(validateIndianPhone(formatted) ? "" : "Enter a valid 10-digit Indian mobile number");
    } else {
      setPhoneError("");
    }
  };

  const handleBookingPhoneChange = (value) => {
    const formatted = formatIndianPhone(value);
    setBookingForm(prev => ({ ...prev, guest_contact: formatted }));
    if (formatted.replace(/\s/g, "").length >= 10) {
      setBookingPhoneError(validateIndianPhone(formatted) ? "" : "Enter a valid 10-digit Indian mobile number");
    } else {
      setBookingPhoneError("");
    }
  };

  const addCheckinFamilyMember = () => setActionForm(prev => ({
    ...prev,
    family_members: [...prev.family_members, { relation: "w/o", name: "", age: "", sex: "F", aadhaar: "", mobile: "", dependent_id: "" }]
  }));

  const removeCheckinFamilyMember = (idx) => setActionForm(prev => ({
    ...prev,
    family_members: prev.family_members.filter((_, i) => i !== idx)
  }));

  const updateCheckinFamilyMember = (idx, field, value) => setActionForm(prev => ({
    ...prev,
    family_members: prev.family_members.map((m, i) => i === idx ? { ...m, [field]: value } : m)
  }));

  // Room-Guest Mapping Functions (REDESIGNED for inline family members)
  const toggleSelfInRoom = (roomIndex) => {
    setRoomGuestMapping(prev => {
      const updated = [...prev];
      
      // If this room already has Self, remove it
      if (updated[roomIndex].has_self) {
        updated[roomIndex].has_self = false;
      } else {
        // Remove Self from all other rooms (Self can only be in one room)
        updated.forEach((room, idx) => {
          if (idx !== roomIndex) {
            room.has_self = false;
          }
        });
        // Add Self to this room
        updated[roomIndex].has_self = true;
      }
      
      // Recalculate charge category for all affected rooms
      return updated.map(room => calculateRoomChargeCategory(room));
    });
  };

  const addFamilyMemberToRoom = (roomIndex) => {
    setRoomGuestMapping(prev => {
      const updated = [...prev];
      updated[roomIndex].family_members.push({
        relation: "w/o",
        name: "",
        age: "",
        sex: "F",
        mobile: "",
        has_org_card: null,   // must be answered (Yes/No) before check-in for an Org booking
        org_id: ""
      });
      // Recalculate charge category
      updated[roomIndex] = calculateRoomChargeCategory(updated[roomIndex]);
      return updated;
    });
  };

  const removeFamilyMemberFromRoom = (roomIndex, memberIndex) => {
    setRoomGuestMapping(prev => {
      const updated = [...prev];
      updated[roomIndex].family_members = updated[roomIndex].family_members.filter((_, idx) => idx !== memberIndex);
      // Recalculate charge category
      updated[roomIndex] = calculateRoomChargeCategory(updated[roomIndex]);
      return updated;
    });
  };

  const updateRoomFamilyMember = (roomIndex, memberIndex, field, value) => {
    setRoomGuestMapping(prev => {
      const updated = [...prev];
      updated[roomIndex].family_members[memberIndex] = {
        ...updated[roomIndex].family_members[memberIndex],
        [field]: value
      };
      // Recalculate charge category
      updated[roomIndex] = calculateRoomChargeCategory(updated[roomIndex]);
      return updated;
    });
  };

  const calculateRoomChargeCategory = (roomMapping) => {
    // Check if any family member lacks org card
    const anyMemberWithoutCard = roomMapping.family_members.some(m => !m.has_org_card);
    
    // If Self is not in this room and there are no family members, keep original category
    if (!roomMapping.has_self && roomMapping.family_members.length === 0) {
      return {
        ...roomMapping,
        charge_category: selectedBooking?.is_org ? roomMapping.room_category : "Non-Org"
      };
    }
    
    // If any family member lacks org card → Non-Org rate
    if (anyMemberWithoutCard) {
      return {
        ...roomMapping,
        charge_category: "Non-Org"
      };
    }
    
    // Removed identity card validation - no longer applicable
    const selfHasValidId = true;  // Always allow check-in
    
    if (roomMapping.has_self && !selfHasValidId) {
      // Removed Def Civ logic - now using Non-Org for non-organization guests
      return {
        ...roomMapping,
        charge_category: selectedBooking?.is_org ? roomMapping.room_category : "Non-Org"
      };
    }
    
    // All conditions met → Original category (Cat I/II for Org, Non-Org for others)
    return {
      ...roomMapping,
      charge_category: selectedBooking?.is_org ? roomMapping.room_category : "Non-Org"
    };
  };

  // Single source of truth for the check-in bill preview, used by both the
  // on-screen "Bill Summary" and the pre-submit rate-change check — so they
  // can never show two different numbers for the same booking.
  const computeCheckInTotals = () => {
    if (!selectedBooking) {
      return { nights: 0, roomChargesTotal: 0, extraBedCharge: 0, totalWithExtra: 0, balance: 0, roomChargesBreakdown: [] };
    }
    // An early arrival moves check-in to today: the extra nights are billed, and the rate is the
    // one in force on that (new) check-in date — same as the backend.
    const earlyDays = earlyArrivalDays(selectedBooking);
    const effectiveCheckIn = earlyDays > 0 ? istTodayStr() : selectedBooking.check_in_date;
    const nights = Math.ceil(
      (new Date(selectedBooking.check_out_date) - new Date(effectiveCheckIn)) / 86400000
    );

    // A mix & match booking uses each room only on some nights (its
    // room_segments). Bill each room for ITS nights — the same thing the
    // backend and the reports do — not every room for the whole stay.
    const segments = [...(selectedBooking.room_segments || [])].sort((x, y) => (x.night_date || "").localeCompare(y.night_date || ""));
    const firstNightRooms = segments.length ? (segments[0].rooms || []) : [];
    const nightsForRoom = (roomNumber) => segments.length === 0
      ? nights
      : segments.filter(seg => (seg.rooms || []).some(r => r.room_number === roomNumber)).length
        + (firstNightRooms.some(r => r.room_number === roomNumber) ? earlyDays : 0);

    let roomChargesTotal = 0;
    const roomChargesBreakdown = roomGuestMapping.map(room => {
      const isOrgRoom = room.charge_category !== "Non-Org";
      const special = (selectedBooking.special_rates || {})[room.room_category];
      const roomRate = special
        ? { rent: special.room_rent, licenseFee: special.license_fee }
        : getRoomRate(settings, effectiveCheckIn, isOrgRoom, room.room_category);
      const ratePerNight = roomRate.rent + roomRate.licenseFee;
      const roomNights = nightsForRoom(room.room_number);
      const roomTotal = ratePerNight * roomNights;
      roomChargesTotal += roomTotal;
      return {
        room_number: room.room_number,
        room_category: room.room_category,
        charge_category: room.charge_category,
        rate_per_night: ratePerNight,
        nights: roomNights,
        total: roomTotal,
      };
    });

    // Extra beds are charged at check-out for the days actually used, not here.
    const extraBedCharge = 0;
    const totalWithExtra = roomChargesTotal + extraBedCharge;
    const balance = totalWithExtra - (selectedBooking.advance_paid || 0);
    return { nights, roomChargesTotal, extraBedCharge, totalWithExtra, balance, roomChargesBreakdown };
  };

  const handleCheckIn = async () => {
    // Staff validation
    if (!actionForm.staff_id) { 
      toast.error("Please select staff member"); 
      return; 
    }
    
    // Phone validation (required for check-in)
    if (!actionForm.guest_contact) {
      toast.error("Phone number is required for check-in");
      return;
    }
    const cleanPhone = actionForm.guest_contact.replace(/\s/g, "");
    if (!validateIndianPhone(cleanPhone)) {
      toast.error("Enter valid 10-digit mobile number");
      return;
    }
    
    // Age validation (required for check-in)
    if (!actionForm.guest_age) {
      toast.error("Age is required");
      return;
    }
    const age = parseInt(actionForm.guest_age);
    if (age < 18 || age > 120) {
      toast.error("Enter valid age (18-120)");
      return;
    }
    
    // Gender validation
    if (!actionForm.guest_sex) {
      toast.error("Please select gender");
      return;
    }
    
    // Address validation (required and min 10 chars)
    if (!actionForm.guest_address || actionForm.guest_address.trim().length < 10) {
      toast.error("Enter complete address (minimum 10 characters)");
      return;
    }
    if (actionForm.guest_address.length > 500) {
      toast.error("Address cannot exceed 500 characters");
      return;
    }
    
    // Identity card validation removed - no longer required for sanitized system

    // Service status validation removed - no longer required for sanitized system

    // Alternate contacts validation
    for (const contact of actionForm.alt_contacts) {
      if (!contact.name.trim() && !contact.mobile) continue; // skip fully empty rows
      if (!contact.name.trim()) { toast.error("Enter name for all alternate contacts"); return; }
      if (!contact.mobile) { toast.error("Enter mobile number for all alternate contacts"); return; }
      const cleanAlt = contact.mobile.replace(/\s/g, "");
      if (!validateIndianPhone(cleanAlt)) { toast.error(`Invalid mobile for alternate contact: ${contact.name}`); return; }
    }

    // Org booking: every family member's "Org card seen?" must be answered — it sets the room's rate.
    if (selectedBooking?.is_org) {
      const unanswered = roomGuestMapping.flatMap((r) => r.family_members).filter((m) => m.has_org_card == null);
      if (unanswered.length) {
        toast.error(`Answer "Org card seen?" for ${unanswered.map((m) => m.name || "each family member").join(", ")}`);
        return;
      }
    }

    // Room-guest assignment validation
    const totalGuestsAssigned = roomGuestMapping.reduce((sum, room) => {
      return sum + (room.has_self ? 1 : 0) + room.family_members.length;
    }, 0);
    
    if (totalGuestsAssigned === 0) {
      toast.error("Please assign Self or add family members to at least one room");
      return;
    }
    
    // Collect all family members from all rooms into a single array for backend
    const allFamilyMembers = [];
    roomGuestMapping.forEach(room => {
      room.family_members.forEach(member => {
        allFamilyMembers.push({
          relation: member.relation,
          name: member.name,
          age: member.age,
          sex: member.sex,
          mobile: member.mobile,
          has_org_card: member.has_org_card,
          org_id: member.has_org_card ? member.org_id : ""  // Only send if card available
        });
      });
    });
    
    // Non-Org rates are a common source of month-end disputes: make staff confirm each time a room
    // will be billed at the Non-Org rate, and say why.
    const nonOrgRooms = roomGuestMapping
      .filter((r) => !selectedBooking.is_org || calculateRoomChargeCategory(r).charge_category === "Non-Org")
      .map((r) => r.room_number);
    if (nonOrgRooms.length > 0) {
      const why = selectedBooking.is_org
        ? "a family member in that room has no Org card"
        : "this booking is marked Non-Org (not an Organization guest)";
      const ok = window.confirm(
        `Room ${nonOrgRooms.join(", ")} will be billed at the NON-ORG rate because ${why}.\n\n` +
        "Press OK only if that is correct. If the guest or family does have valid Org status, press Cancel and fix it first."
      );
      if (!ok) return;
    }

    // If the recalculated total no longer matches what this booking was
    // originally quoted at (most commonly: a scheduled rate change took
    // effect between when it was booked and today's check-in), stop and
    // make staff explicitly confirm the new amount rather than silently
    // charging a different number than what the guest was told.
    const { totalWithExtra } = computeCheckInTotals();
    const quotedTotal = selectedBooking.total_amount || 0;
    if (Math.abs(totalWithExtra - quotedTotal) > 0.5) {
      setRateChangeConfirm({ oldTotal: quotedTotal, newTotal: totalWithExtra, cleanPhone, allFamilyMembers });
      return;
    }

    await submitCheckIn(cleanPhone, allFamilyMembers);
  };

  const submitCheckIn = async (cleanPhone, allFamilyMembers) => {
    try {
      const formattedPhone = "+91 " + cleanPhone.replace(/^\+91/, "");
      await axios.post(`${API}/bookings/check-in`, {
        booking_id: selectedBooking.id,
        staff_id: actionForm.staff_id,
        extra_beds: actionForm.extra_beds,
        notes: actionForm.notes,
        guest_contact: formattedPhone,
        guest_age: actionForm.guest_age ? parseInt(actionForm.guest_age) : undefined,
        guest_sex: actionForm.guest_sex || undefined,
        guest_address: actionForm.guest_address || undefined,
        org_color: actionForm.org_color || undefined,  // Organization color for Org guests
        bank_name: actionForm.bank_name || undefined,
        bank_ifsc: actionForm.bank_ifsc || undefined,
        bank_account: actionForm.bank_account || undefined,
        upi_id: actionForm.upi_id || undefined,
        upi_phone: actionForm.upi_phone || undefined,
        planned_early_checkout_date: actionForm.planned_early_checkout_date || undefined,  // Early checkout notification
        allow_early_arrival: earlyArrivalDays(selectedBooking) > 0,  // staff saw the early-arrival notice in this dialog
        family_members: allFamilyMembers.length > 0 ? allFamilyMembers : undefined,
        room_guest_mapping: roomGuestMapping,  // Send room-guest mapping with inline family members
        alt_contacts: actionForm.alt_contacts.filter(c => c.name.trim() && c.mobile).map(c => ({
          name: c.name.trim(),
          mobile: "+91 " + c.mobile.replace(/\s/g, "").replace(/^\+91/, "")
        }))
      });
      toast.success("Check-in successful!");

      // Generate Org Data Form for Organization guests
      if (selectedBooking.is_org) {
        setTimeout(async () => {
          try {
            const { generateOrgDataForm } = await import("../utils/pdfUtils");
            // Pass booking with family members from check-in form
            const bookingWithFamily = {
              ...selectedBooking,
              family_members: allFamilyMembers
            };
            const filename = generateOrgDataForm(bookingWithFamily);
            toast.info(`📄 Org Data Form: ${filename} downloaded. Print and fill manually.`, { duration: 10000 });
          } catch (err) {
            console.error("Org Data Form generation failed:", err);
            toast.error("Check-in is saved, but the Org Data Form PDF could not be generated. Please tell the administrator.");
          }
        }, 500);
      }

      // Record toiletry kits consumption if qty > 0
      if (actionForm.toiletry_kits_qty > 0 && actionForm.toiletry_kits_item_id) {
        const bookedRooms = selectedBooking?.room_numbers || [];
        axios.post(`${API}/toiletry/consumption`, {
          item_id: actionForm.toiletry_kits_item_id,
          quantity: actionForm.toiletry_kits_qty,
          booking_id: selectedBooking?.id,
          room_number: bookedRooms.join(", "),
          notes: `Issued at check-in — Booking ${selectedBooking?.booking_number}`,
        }).catch(() => toast.error("Kits recorded in check-in but toiletry stock update failed"));
      }

      setShowCheckIn(false);
      setRoomGuestMapping([]); // Reset room-guest mapping first
      setSelectedBooking(null); // Clear selected booking
      resetActionForm(); // Reset form
      setPhoneError(""); // Clear phone error
      setRateChangeConfirm(null);
      fetchData(); // Refresh booking list
    } catch (error) {
      toast.error(error.response?.data?.detail || "Check-in failed");
    }
  };

  const handleProceedToFeedback = () => {
    if (!actionForm.staff_id) { toast.error("Please select staff member"); return; }

    // A check-out dated well after the booked date bills extra nights: make staff confirm it.
    let confirmLate = false;
    if ((checkoutQuote?.late_nights || 0) >= 2) {
      const ok = window.confirm(
        `This check-out is dated ${checkoutDate}, ${checkoutQuote.late_nights} nights after the booked date ` +
        `(${checkoutQuote.booked_check_out_date}). It adds ${fmtINR(checkoutQuote.late_extra_amount)} to the bill.\n\n` +
        "Press OK only if the guest really stayed until then. If they left on the booked date, press Cancel and change the Checkout Date."
      );
      if (!ok) return;
      confirmLate = true;
    }

    // The amount collected must match the bill, or staff say why (an unentered advance or extra
    // bed was the usual cause of October's unexplained shortfalls and excess payments).
    let paymentDifferenceReason = "";
    if (checkoutQuote) {
      const due = Number(checkoutQuote.amount_due_now || 0);
      const paid = Number(actionForm.final_payment || 0);
      const diff = Math.round((paid - due) * 100) / 100;
      if (Math.abs(diff) > 0.5) {
        const what = diff < 0 ? `${fmtINR(-diff, 0)} will remain unpaid` : `${fmtINR(diff, 0)} more than the bill`;
        const reason = window.prompt(
          `Amount due is ${fmtINR(due, 0)} but ${fmtINR(paid, 0)} is entered (${what}).\n\n` +
          "First check: an advance taken but not entered? An extra bed not entered? A wrong rate?\n" +
          "If the amount is right, type the reason (it is saved on the booking). Cancel to go back and fix it."
        );
        if (reason === null) return;
        if (!reason.trim()) { toast.error("A reason is needed when the amount differs from the bill"); return; }
        paymentDifferenceReason = reason.trim();
      }
    }

    // Zero or negative payment — skip all payment detail validation
    if (actionForm.final_payment <= 0) {
      setPendingCheckoutBooking({ ...selectedBooking, _checkoutForm: { ...actionForm, confirm_late: confirmLate, payment_difference_reason: paymentDifferenceReason } });
      setShowCheckOut(false);
      setShowFeedback(true);
      return;
    }

    // Validate payment details based on payment mode
    if (actionForm.payment_mode) {
      if (!actionForm.payment_id) {
        const modeLabel = actionForm.payment_mode === "cash" ? "Receipt Number" :
                         actionForm.payment_mode === "card" ? "Card Transaction Reference" :
                         actionForm.payment_mode === "upi" ? "UPI Transaction ID" :
                         "Bank Transfer Reference";
        toast.error(`Please enter ${modeLabel}`);
        return;
      }
    }

    setPendingCheckoutBooking({ ...selectedBooking, _checkoutForm: { ...actionForm, confirm_late: confirmLate, payment_difference_reason: paymentDifferenceReason } });
    setShowCheckOut(false);
    setShowFeedback(true);
  };

  const handleFeedbackSubmitted = async () => {
    setShowFeedback(false);
    const booking = pendingCheckoutBooking;
    const form = booking._checkoutForm;
    try {
      const response = await axios.post(`${API}/bookings/check-out`, {
        booking_id: booking.id,
        staff_id: form.staff_id,
        final_payment: form.final_payment,
        payment_mode: form.payment_mode,
        payment_id: form.payment_id,
        notes: form.notes,
        extra_beds_checkout: form.extra_beds_checkout || 0,
        extra_bed_days: form.extra_bed_days || 0,
        extra_bed_from: form.extra_bed_from || undefined,
        actual_checkout_date: form.actual_checkout_date || istTodayStr(),
        confirm_late: !!form.confirm_late,
        confirm_payment_difference: !!form.payment_difference_reason,
        payment_difference_reason: form.payment_difference_reason || undefined,
        waive_penalty: user?.role === "admin" && !!form.waive_penalty,
        // Include payment details
        card_last4: form.card_last4 || undefined,
        card_type: form.card_type || undefined,
        upi_id: form.upi_id || undefined,
        upi_phone: form.upi_phone || undefined,
        bank_name: form.bank_name || undefined,
        bank_ifsc: form.bank_ifsc || undefined,
        bank_account: form.bank_account || undefined
      });
      
      toast.success("Check-out successful!");
      
      // Get updated booking from response for PDF generation
      const updatedBooking = response.data.booking || {
        ...booking,
        final_payment: form.final_payment,
        extra_beds_checkout: form.extra_beds_checkout || 0,
        extra_bed_days: form.extra_bed_days || 0,
        extra_bed_charge_checkout: (form.extra_beds_checkout || 0) * (form.extra_bed_days || 0) * 75
      };
      
      // Generate receipt with updated booking data
      const result = generateCheckoutReceipt(updatedBooking, settings);
      showPDFNotification(result, "Checkout Receipt Generated", true);
      setPendingCheckoutBooking(null);
      setSelectedBooking(null);
      setActionForm({ 
        staff_id: "", notes: "", final_payment: 0, payment_mode: "", payment_id: "",
        reason: "", refund_amount: 0, extra_beds: 0,
        extra_beds_checkout: 0, extra_bed_days: 0,
        card_last4: "", card_type: "", upi_id: "", upi_phone: "",
        bank_name: "", bank_ifsc: "", bank_account: "",
        guest_contact: "", guest_age: "", guest_sex: "", guest_address: "",
        family_members: [] 
      });
      fetchData();
      fetchOverdueCheckouts();
    } catch (error) {
      const d = error.response?.data?.detail;
      toast.error((d && typeof d === "object" ? d.message : d) || "Check-out failed");
    }
  };

  const openCancelDialog = async (booking) => {
    setSelectedBooking(booking);
    setRefundInfo(null);
    // Reset reason field when opening cancel dialog
    setActionForm(prev => ({ ...prev, reason: "", refund_amount: 0 }));
    setShowCancel(true);
    try {
      const res = await axios.get(`${API}/bookings/${booking.id}/calculate-refund`);
      setRefundInfo(res.data);
      setActionForm(prev => ({ ...prev, refund_amount: res.data.refund_amount }));
    } catch (err) {
      console.error("Failed to calculate refund:", err);
      toast.error("Could not load the refund amount. If you cancel now, the refund will be worked out automatically from the cancellation policy.");
    }
  };

  const openDeleteDialog = (booking) => {
    setBookingToDelete(booking);
    setShowDeleteConfirm(true);
  };

  const handleDeleteBooking = async () => {
    if (!bookingToDelete) return;
    
    try {
      await axios.delete(`${API}/bookings/${bookingToDelete.id}`);
      toast.success(`Booking #${bookingToDelete.booking_number} permanently deleted`);
      setShowDeleteConfirm(false);
      setBookingToDelete(null);
      fetchData(); // Refresh bookings list
    } catch (error) {
      console.error("Delete booking error:", error);
      toast.error(error.response?.data?.detail || "Failed to delete booking");
    }
  };

  const openCheckInDialog = (booking) => {
    setSelectedBooking(booking);
    
    // Auto-fill check-in form with booking data (keep fields editable)
    setActionForm(prev => ({
      ...prev,
      // Contact details from booking
      guest_contact: booking.guest_contact || "",
      
      // Bank details from booking (if available)
      bank_name: booking.bank_name || "",
      bank_ifsc: booking.bank_ifsc || "",
      bank_account: booking.bank_account || "",
      
      // UPI details from booking (if available)
      upi_id: booking.upi_id || "",
      upi_phone: booking.upi_phone || "",
      
      // Organization color (if already set during booking)
      org_color: booking.org_color || "",
      
      // Reset other fields to empty (will be filled during check-in)
      staff_id: "",
      extra_beds: 0,
      notes: "",
      guest_age: booking.guest_age || 
                 (booking.member_ages && booking.member_ages.length > 0 && booking.member_ages[0]) 
                 ? String(booking.guest_age || booking.member_ages[0])
                 : "",  // Autofill from guest_age or M1 age
      guest_sex: booking.guest_sex || "M",  // Default to Male
      guest_address: "",
      family_members: []
    }));
    
    // Initialize room-guest mapping based on booked rooms (NEW STRUCTURE)
    const roomIds = booking.room_ids || [];
    const roomNumbers = booking.room_numbers || [];
    const roomCategories = booking.room_categories || [];
    
    const initialMapping = roomIds.map((roomId, index) => ({
      room_id: roomId,
      room_number: roomNumbers[index] || `Room ${index + 1}`,
      room_category: roomCategories[index] || "Cat I",
      has_self: false,  // Whether Self is assigned to this room
      family_members: [],  // Family members directly in this room
      // A Non-Org booking pays Non-Org for every room from the start. This
      // used to begin at the room's own category for everyone and was only
      // corrected once a guest was assigned to that room — so a room left
      // unassigned in a multi-room Non-Org booking was billed at the Org rate.
      charge_category: booking.is_org ? (roomCategories[index] || "Cat I") : "Non-Org"
    }));
    
    setRoomGuestMapping(initialMapping);
    
    // P2: Initialize room modification state
    setModifiedRoomIds(roomIds);
    setShowRoomModification(false);
    
    // Fetch available rooms for potential room change
    fetchAvailableRoomsForCheckIn(booking);

    // Fetch toiletry items for kits-issued field
    axios.get(`${API}/toiletry/items`).then(r => setToiletryItems(r.data)).catch(() => {});

    setShowCheckIn(true);
  };

  // P2: Fetch available rooms for check-in (for room modification)
  const fetchAvailableRoomsForCheckIn = async (booking) => {
    try {
      const response = await axios.get(`${API}/rooms/available`, {
        params: {
          // From today if the guest is arriving early, so a room taken for the early nights isn't offered
          check_in: earlyArrivalDays(booking) > 0 ? istTodayStr() : booking.check_in_date,
          check_out: booking.check_out_date,
          exclude_booking_id: booking.id  // Exclude current booking to show currently assigned rooms
        }
      });
      
      // Combine available rooms with currently assigned rooms
      const currentRooms = rooms.filter(r => booking.room_ids.includes(r.id));
      const availableRooms = response.data;
      
      // Merge and deduplicate
      const allAvailableRooms = [...currentRooms, ...availableRooms].reduce((acc, room) => {
        if (!acc.find(r => r.id === room.id)) {
          acc.push(room);
        }
        return acc;
      }, []);
      
      setAvailableRoomsForCheckIn(allAvailableRooms);
    } catch (error) {
      console.error("Failed to fetch available rooms:", error);
      toast.error("Could not load available rooms");
    }
  };

  // P2: Toggle room modification mode
  const toggleRoomModification = () => {
    setShowRoomModification(!showRoomModification);
  };

  // P2: Update modified room selection
  const handleRoomChange = (oldRoomId, newRoomId) => {
    const newRoomIds = modifiedRoomIds.map(id => id === oldRoomId ? newRoomId : id);
    setModifiedRoomIds(newRoomIds);
    
    // Update room-guest mapping to reflect new room
    const newRoom = availableRoomsForCheckIn.find(r => r.id === newRoomId);
    if (newRoom) {
      setRoomGuestMapping(prev => prev.map(room => {
        if (room.room_id === oldRoomId) {
          return {
            ...room,
            room_id: newRoom.id,
            room_number: newRoom.room_number,
            room_category: newRoom.category,
            charge_category: room.charge_category === "Non-Org" ? "Non-Org" : newRoom.category
          };
        }
        return room;
      }));
    }
  };

  // P2: Apply room changes to booking before check-in
  const applyRoomChanges = async () => {
    try {
      // Update booking with new room assignments
      await axios.put(`${API}/bookings/${selectedBooking.id}/update-rooms`, {
        room_ids: modifiedRoomIds
      });
      
      toast.success("Room assignments updated");
      setShowRoomModification(false);
      
      // Refresh booking data
      const updatedBooking = await axios.get(`${API}/bookings/${selectedBooking.id}`);
      setSelectedBooking(updatedBooking.data);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to update room assignments");
    }
  };

  // defaultDate: for a guest already past their booked check-out date the screen starts at the
  // BOOKED date, not today — so a forgotten check-out is not silently billed for every day since.
  // Staff must change the date deliberately if the guest really stayed on.
  const openCheckOutDialog = (booking, defaultDate) => {
    setSelectedBooking(booking);
    const overdue = booking?.check_out_date && booking.check_out_date < istTodayStr();
    setActionForm(prev => ({ ...prev, waive_penalty: false, extra_bed_from: "", actual_checkout_date: defaultDate || (overdue ? booking.check_out_date : undefined) }));
    setShowCheckOut(true);
  };

  // The check-out screen's bill comes from the server (GET .../checkout-quote) — the same
  // calculation check-out stores — so what staff collect, the stored total and every report
  // agree. Nights billed = nights actually stayed (a late check-out is billed to the date
  // entered); extra beds = beds x days entered below. Re-fetched whenever the date or bed
  // fields change.
  const checkoutDate = actionForm.actual_checkout_date || istTodayStr();
  useEffect(() => {
    setCheckoutQuote(null);
    setCheckoutQuoteError(false);
    if (!showCheckOut || !selectedBooking?.id) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await axios.get(`${API}/bookings/${selectedBooking.id}/checkout-quote`, {
          params: {
            actual_checkout_date: checkoutDate,
            extra_beds: actionForm.extra_beds_checkout || 0,
            extra_bed_days: actionForm.extra_bed_days || 0,
            waive_penalty: user?.role === "admin" && !!actionForm.waive_penalty,
            extra_bed_from: actionForm.extra_bed_from || undefined,
          },
        });
        if (!cancelled) setCheckoutQuote(res.data);
      } catch (error) {
        if (!cancelled) {
          setCheckoutQuoteError(true);
          toast.error(
            error.response?.data?.detail || "Could not calculate the bill. Use Amend Amount to enter it by hand and tell the administrator.",
            { id: "checkout-quote-failed" }
          );
        }
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCheckOut, selectedBooking?.id, checkoutDate, actionForm.extra_beds_checkout, actionForm.extra_bed_days, actionForm.waive_penalty, actionForm.extra_bed_from]);

  // Nights between check-in and the check-out date entered (caps "days used" for extra beds).
  const checkoutStayNights = () => Math.max(
    1, Math.round((new Date(checkoutDate) - new Date(selectedBooking?.check_in_date)) / 86400000)
  );

  // Days between today (IST) and the booked check-in date, when the guest arrives EARLY (owner
  // ruling: staff may check a guest in before the booked date). 0 = on time or late.
  const earlyArrivalDays = (booking) => {
    if (!booking?.check_in_date) return 0;
    const days = Math.round((new Date(booking.check_in_date) - new Date(istTodayStr())) / 86400000);
    return days > 0 ? days : 0;
  };

  const handleCancel = async () => {
    try {
      // If the refund preview never loaded, send NO amount — the server then
      // applies the cancellation policy itself. (This used to send 0, which
      // cancelled the booking with no refund queued for the guest.)
      const res = await axios.post(`${API}/bookings/cancel`, {
        booking_id: selectedBooking.id,
        reason: actionForm.reason,
        refund_amount: refundInfo ? refundInfo.refund_amount : undefined
      });
      toast.success(`Booking cancelled. Refund: ${fmtINR(res.data?.refund_amount ?? refundInfo?.refund_amount ?? 0, 0)}`);
      setShowCancel(false);
      setSelectedBooking(null);
      setRefundInfo(null);
      setActionForm({ staff_id: "", notes: "", final_payment: 0, payment_mode: "", reason: "", refund_amount: 0, extra_beds: 0,
        extra_beds_checkout: 0, extra_bed_days: 0,
        guest_contact: "", guest_age: "", guest_sex: "", guest_address: "",
        bank_name: "", bank_ifsc: "", bank_account: "", upi_id: "", upi_phone: "", family_members: [] });
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Cancellation failed");
    }
  };

  const handleSearchGuestHistory = async () => {
    if (!guestHistorySearch.phone && !guestHistorySearch.aadhaar && !guestHistorySearch.name) {
      toast.error("Please enter at least one search parameter");
      return;
    }

    setLoadingHistory(true);
    try {
      const params = {};
      if (guestHistorySearch.phone) {
        params.phone_number = guestHistorySearch.phone;
      }
      if (guestHistorySearch.aadhaar) {
        params.aadhaar_number = guestHistorySearch.aadhaar;
      }
      if (guestHistorySearch.name) {
        params.guest_name = guestHistorySearch.name;
      }

      const response = await axios.get(`${API}/guest-history`, { params });
      
      if (response.data.found) {
        setGuestHistoryData(response.data);
        toast.success(`Found ${response.data.statistics.total_bookings} booking(s)`);
      } else {
        setGuestHistoryData(null);
        toast.info("No booking history found for this guest");
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to fetch guest history");
      setGuestHistoryData(null);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handlePrintBookingSlips = () => {
    // Get confirmed or checked-in bookings
    const eligibleBookings = bookings.filter(b => 
      b.status === "confirmed" || b.status === "checked_in"
    );
    
    if (eligibleBookings.length === 0) {
      toast.error("No confirmed or checked-in bookings to print");
      return;
    }
    
    // Import and generate
    import("../utils/pdfUtils").then(module => {
      const result = module.generateBookingSlips(eligibleBookings);
      toast.success(`Generated ${result.count} booking slip(s): ${result.filename}`);
    });
  };

  // Stay Extension handlers
  const openExtendDialog = (booking) => {
    setSelectedBooking(booking);
    setExtendNewCheckOut("");
    setExtensionPlan(null);
    setShowExtensionConfirm(false);
    setShowExtendDialog(true);
  };

  const handlePlanExtension = async () => {
    if (!extendNewCheckOut) { toast.error("Select new checkout date"); return; }
    setExtensionPlanLoading(true);
    try {
      const res = await fetch(`${API}/bookings/${selectedBooking.id}/plan-extension?new_check_out_date=${extendNewCheckOut}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sessionStorage.getItem('token')}` },
      });
      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const e = await res.json();
          if (typeof e.detail === "string") detail = `${res.status}: ${e.detail}`;
          else if (Array.isArray(e.detail)) detail = `${res.status}: ${e.detail.map(d => d.msg).join("; ")}`;
          else detail = `${res.status}: ${JSON.stringify(e)}`;
        } catch {}
        toast.error(detail);
        return;
      }
      const data = await res.json();
      setExtensionPlan(data);
      if (data.status !== "impossible") setShowExtensionConfirm(true);
    } catch (err) { toast.error(`Network error: ${err.message}`); }
    finally { setExtensionPlanLoading(false); }
  };

  const handleConfirmExtension = async () => {
    if (!extensionPlan) return;
    setExtensionConfirmLoading(true);
    try {
      const res = await fetch(`${API}/bookings/${selectedBooking.id}/confirm-extension`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionStorage.getItem('token')}`,
        },
        body: JSON.stringify({ new_check_out_date: extendNewCheckOut, amendments: extensionPlan.proposed_amendments }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.detail || "Failed to confirm extension"); return; }
      toast.success("Stay extended successfully!");
      setShowExtendDialog(false);
      setShowExtensionConfirm(false);
      setExtensionPlan(null);
      await fetchData();  // was fetchBookings(), which does not exist: it threw after a SUCCESSFUL extension and showed "Network error"
    } catch { toast.error("Network error"); }
    finally { setExtensionConfirmLoading(false); }
  };

  // Amendment handlers
  const handleOpenAmend = (booking) => {
    console.log("Opening amend dialog for booking:", booking);
    setAmendBooking(booking);
    setAmendForm({
      check_in_date: parseISO(booking.check_in_date),
      check_out_date: parseISO(booking.check_out_date),
      room_ids: booking.room_ids || [],
      num_rooms: booking.num_rooms || 1,
      total_members: booking.total_members || 1,
      member_ages: booking.member_ages || [0],
      additional_advance: 0,
      payment_mode: "",
      payment_id: "",
      bank_name: "",
      bank_ifsc: "",
      bank_account: "",
      upi_id: "",
      upi_phone: "",
      amendment_reason: ""
    });
    // Fetch available rooms for the booking's current dates
    fetchAvailableRoomsForAmend(
      parseISO(booking.check_in_date),
      parseISO(booking.check_out_date),
      booking.id
    );
    console.log("Setting showAmend to true");
    setShowAmend(true);
  };

  const fetchAvailableRoomsForAmend = async (checkIn, checkOut, excludeBookingId) => {
    if (!checkIn || !checkOut) { setAvailableRoomsForAmend([]); return; }
    setLoadingRoomsForAmend(true);
    try {
      // Use /api/rooms/available with exclude_booking_id to include currently booked rooms
      const response = await axios.get(`${API}/rooms/available`, {
        params: {
          check_in: format(checkIn, "yyyy-MM-dd"),
          check_out: format(checkOut, "yyyy-MM-dd"),
          exclude_booking_id: excludeBookingId
        }
      });
      setAvailableRoomsForAmend(response.data || []);
    } catch (error) {
      toast.error("Failed to check room availability");
      setAvailableRoomsForAmend([]);
    } finally {
      setLoadingRoomsForAmend(false);
    }
  };

  const calculateAmendmentCost = () => {
    if (!amendBooking || !amendForm.check_in_date || !amendForm.check_out_date || amendForm.room_ids.length === 0) {
      return { oldTotal: 0, newTotal: 0, difference: 0, nights: 0 };
    }

    const nights = Math.max(1, Math.floor((amendForm.check_out_date - amendForm.check_in_date) / (1000 * 60 * 60 * 24)));
    
    console.log("=== Frontend Cost Calculation ===");
    console.log("Nights:", nights);
    console.log("Selected room IDs:", amendForm.room_ids);
    console.log("Available rooms:", availableRoomsForAmend);
    
    // Get selected rooms for amendment
    const selectedRooms = availableRoomsForAmend.filter(r => amendForm.room_ids.includes(r.id));
    console.log("Selected rooms:", selectedRooms);
    
    // Calculate new total
    let newTotal = 0;
    selectedRooms.forEach(room => {
      // Rate resolved by the (possibly amended) check-in date — matches
      // backend amend_booking, so this preview can't disagree with the
      // saved total once a scheduled rate change is in play.
      const { rent, licenseFee } = getRoomRate(settings, amendForm.check_in_date, amendBooking.is_org, room.category);
      const rate = rent + licenseFee;
      console.log(`Room ${room.room_number} (${room.category}): ${fmtINR(rate, 0)} × ${nights} nights = ${fmtINR(rate * nights, 0)}`);
      newTotal += (rate || 0) * nights;
    });

    const oldTotal = amendBooking.total_amount || 0;
    const difference = newTotal - oldTotal;
    
    console.log("Old Total:", oldTotal);
    console.log("New Total:", newTotal);
    console.log("Difference:", difference);
    console.log("=== End Calculation ===");

    return { oldTotal, newTotal, difference, nights };
  };

  // Auto-populate additional advance when cost increases
  useEffect(() => {
    if (amendForm.check_in_date && amendForm.check_out_date && amendForm.room_ids.length > 0) {
      const cost = calculateAmendmentCost();
      if (cost.difference > 0) {
        setAmendForm(prev => ({
          ...prev,
          additional_advance: cost.difference
        }));
      } else if (cost.difference <= 0) {
        // For refunds or no change, set additional_advance to 0
        setAmendForm(prev => ({
          ...prev,
          additional_advance: 0
        }));
      }
    }
  }, [amendForm.check_in_date, amendForm.check_out_date, amendForm.room_ids, availableRoomsForAmend]);

  const handleAmendBooking = async () => {
    try {
      const costAnalysis = calculateAmendmentCost();
      
      // Only validate payment details if cost increased (refunds don't need payment validation)
      if (costAnalysis.difference > 0) {
        // Validate additional advance if cost increased
        if (amendForm.additional_advance < costAnalysis.difference) {
          toast.error(`Additional advance required: ${fmtINR(costAnalysis.difference, 0)}`);
          return;
        }

        // Validate payment details if additional advance required
        if (amendForm.additional_advance > 0) {
          if (!amendForm.payment_mode) {
            toast.error("Please select payment mode");
            return;
          }
          
          // Validate payment details based on mode
          if (amendForm.payment_mode === "UPI") {
            if (!amendForm.upi_id && !amendForm.upi_phone) {
              toast.error("Please fill UPI ID or UPI Phone");
              return;
            }
          } else if (amendForm.payment_mode === "Bank Transfer") {
            if (!amendForm.bank_name || !amendForm.bank_account) {
              toast.error("Please fill Bank Name and Account Number");
              return;
            }
          }
          // Cash mode doesn't need additional details
        }
      }

      const payload = {
        booking_id: amendBooking.id,
        check_in_date: format(amendForm.check_in_date, "yyyy-MM-dd"),
        check_out_date: format(amendForm.check_out_date, "yyyy-MM-dd"),
        room_ids: amendForm.room_ids,
        num_rooms: amendForm.num_rooms,
        total_members: amendForm.total_members,
        member_ages: amendForm.member_ages,
        additional_advance: costAnalysis.difference > 0 ? amendForm.additional_advance : 0,
        payment_mode: costAnalysis.difference > 0 ? (amendForm.payment_mode || null) : null,
        payment_id: costAnalysis.difference > 0 ? (amendForm.payment_id || null) : null,
        bank_name: costAnalysis.difference > 0 ? (amendForm.bank_name || null) : null,
        bank_ifsc: costAnalysis.difference > 0 ? (amendForm.bank_ifsc || null) : null,
        bank_account: costAnalysis.difference > 0 ? (amendForm.bank_account || null) : null,
        upi_id: costAnalysis.difference > 0 ? (amendForm.upi_id || null) : null,
        upi_phone: costAnalysis.difference > 0 ? (amendForm.upi_phone || null) : null,
        amendment_reason: amendForm.amendment_reason || null
      };

      const response = await axios.post(`${API}/bookings/amend`, payload);
      
      toast.success(`Booking amended successfully!`);
      
      // Show changes summary
      if (response.data.changes && response.data.changes.length > 0) {
        setTimeout(() => {
          toast.info(
            `Changes: ${response.data.changes.join("; ")}`,
            { duration: 8000 }
          );
        }, 500);
      }

      setShowAmend(false);
      setAmendBooking(null);
      fetchData();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to amend booking");
    }
  };

  const resetGuestHistorySearch = () => {
    setGuestHistorySearch({ phone: "", aadhaar: "", name: "" });
    setGuestHistoryData(null);
  };

  const triggerPDFDownload = (blobUrl, filename) => {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper function for PDF download notification
  const showPDFNotification = (result, title = "PDF Generated", autoDownload = false) => {
    if (autoDownload) {
      triggerPDFDownload(result.blobUrl, result.filename);
    }
    toast.success(
      <div className="flex flex-col gap-2">
        <div className="font-semibold">
          ✓ {title}
        </div>
        <div className="text-sm text-gray-600">
          {autoDownload ? `Downloading: ${result.filename}` : result.filename}
        </div>
        <button
          onClick={() => {
            window.open(result.blobUrl, '_blank');
            toast.dismiss();
          }}
          className="mt-2 px-4 py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          📄 Open PDF
        </button>
      </div>,
      {
        duration: 10000,
        style: { minWidth: '350px' }
      }
    );
  };


  const handleProcessRefund = async (refund) => {
    setRefundAction(refund);
    setRefundForm({ transaction_ref: "", refund_date: format(new Date(), "yyyy-MM-dd"), notes: "" });
  };

  const handleConfirmRefund = async () => {
    if (!refundForm.transaction_ref) {
      toast.error("Please enter transaction reference");
      return;
    }
    try {
      await axios.put(`${API}/refunds/${refundAction.id}`, {
        status: "completed",
        transaction_ref: refundForm.transaction_ref,
        refund_date: refundForm.refund_date,
        notes: refundForm.notes
      });
      toast.success("Refund marked as completed!");
      setRefundAction(null);
      fetchPendingRefunds();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to process refund");
    }
  };

  const getStatusBadge = (status) => {
    const styles = {
      confirmed: "badge-info",
      checked_in: "badge-success",
      checked_out: "badge-warning",
      cancelled: "badge-danger"
    };
    const labels = {
      confirmed: "Confirmed",
      checked_in: "Checked In",
      checked_out: "Checked Out",
      cancelled: "Cancelled"
    };
    return <Badge className={styles[status]}>{labels[status]}</Badge>;
  };

  const selectedRooms = availableRooms.filter(r => bookingForm.room_ids.includes(r.id));
  const calculateTotalRate = () => {
    return selectedRooms.reduce((total, room) => {
      // Rate resolved by the selected check-in date, not "today" — this is
      // the exact preview that was silently ignoring a scheduled future
      // rate change.
      const { rent, licenseFee } = getRoomRate(settings, bookingForm.check_in_date, bookingForm.is_org, room.category);
      return total + (rent + licenseFee || 0);
    }, 0);
  };
  const totalRoomRate = calculateTotalRate();
  const nights = bookingForm.check_in_date && bookingForm.check_out_date
    ? Math.ceil((bookingForm.check_out_date - bookingForm.check_in_date) / (1000 * 60 * 60 * 24))
    : 0;

  const ranks = settings?.ranks || [];
  const colors = settings?.colors || ["Red", "Green", "Brown", "Orange", "Yellow", "Violet", "Black", "Blue", "White", "Light Blue"];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64" data-testid="bookings-loading">
        <div className="spinner"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="bookings-page">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-800" style={{ fontFamily: 'Outfit, sans-serif' }}>
            Bookings
          </h1>
          <p className="text-slate-500 mt-1">Manage reservations, check-ins & check-outs</p>
        </div>
        <div className="flex gap-3 flex-wrap">
          <Button
            variant="outline"
            onClick={() => { fetchPendingRefunds(); setShowPendingRefunds(true); }}
            className="flex items-center gap-2 text-amber-700 border-amber-300 hover:bg-amber-50"
            data-testid="pending-refunds-btn"
          >
            <ArrowCounterClockwise size={20} />
            Pending Refunds
          </Button>
          <Button
            variant="outline"
            onClick={() => setShowGuestHistory(true)}
            className="flex items-center gap-2 text-indigo-700 border-indigo-300 hover:bg-indigo-50"
            data-testid="guest-history-btn"
          >
            <MagnifyingGlass size={20} />
            Guest History
          </Button>
          <Button
            variant="outline"
            onClick={handlePrintBookingSlips}
            className="flex items-center gap-2 text-green-700 border-green-300 hover:bg-green-50"
            data-testid="print-slips-btn"
          >
            <FilePdf size={20} />
            Print Booking Slips
          </Button>
          <Button
            onClick={() => setShowNewBooking(true)}
            className="earms-btn-primary flex items-center gap-2"
            data-testid="new-booking-btn"
            disabled={isViewer}
            title={isViewer ? "Viewers cannot create bookings" : "Create new booking"}
          >
            <Plus size={20} />
            New Booking
          </Button>
        </div>
      </div>

      {/* Stale confirmed bookings — checkout date already passed, never checked in/out */}
      {staleConfirmed.length > 0 && staleBannerOpen && (
        <Card className="earms-card border-2 border-amber-300 bg-amber-50">
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <Warning size={22} className="text-amber-600 mt-0.5 flex-shrink-0" weight="fill" />
                <div>
                  <p className="font-semibold text-amber-900">
                    {staleConfirmed.length} booking{staleConfirmed.length > 1 ? "s" : ""} need{staleConfirmed.length === 1 ? "s" : ""} attention
                  </p>
                  <p className="text-sm text-amber-800 mt-0.5">
                    Still "Confirmed" but the planned checkout date has passed and the guest was never checked in/out.
                    If they really stayed, mark when they left below. If it never happened, cancel it from the booking's row.
                  </p>
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setStaleBannerOpen(false)} className="text-amber-700 flex-shrink-0">
                <X size={18} />
              </Button>
            </div>
            <div className="mt-3 space-y-2">
              {staleConfirmed.map((bk) => (
                <div key={bk.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white rounded-lg border border-amber-200 p-3">
                  <div className="text-sm text-slate-700">
                    <span className="font-medium">{bk.booking_number}</span> — {bk.guest_name} — room(s) {(bk.rooms || []).join(", ")}
                    <br className="sm:hidden" />
                    <span className="text-slate-500"> · {bk.check_in_date} → {bk.check_out_date} · {bk.days_since_planned_checkout}d past checkout</span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleMarkDeparted(bk)}
                    className="text-amber-700 border-amber-400 hover:bg-amber-100 flex-shrink-0"
                  >
                    Mark departed
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Checked in, planned check-out date passed, not yet checked out */}
      {overdueCheckouts.length > 0 && (
        <Card className="earms-card border-2 border-red-300 bg-red-50" data-testid="overdue-checkout-banner">
          <CardContent className="p-4">
            <div className="flex items-start gap-3">
              <Warning size={22} className="text-red-600 mt-0.5 flex-shrink-0" weight="fill" />
              <div>
                <p className="font-semibold text-red-900">
                  {overdueCheckouts.length} guest{overdueCheckouts.length > 1 ? "s are" : " is"} still checked in past the planned check-out date
                </p>
                <p className="text-sm text-red-800 mt-0.5">
                  These bookings were due to check out but have not been checked out. If the guest has left, check them out
                  (the screen opens at the booked check-out date). If they are staying longer, use Extend.
                </p>
              </div>
            </div>
            <div className="mt-3 space-y-2">
              {overdueCheckouts.map((bk) => {
                const full = bookings.find((b) => b.id === bk.id) || bk;
                return (
                  <div key={bk.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white rounded-lg border border-red-200 p-3">
                    <div className="text-sm text-slate-700">
                      <span className="font-medium">{bk.booking_number}</span> — {bk.guest_name} — room(s) {(bk.rooms || []).join(", ")}
                      <br className="sm:hidden" />
                      <span className="text-slate-500"> · due out {format(parseISO(bk.check_out_date), "dd/MM/yyyy")} · {bk.days_overdue} day{bk.days_overdue > 1 ? "s" : ""} overdue</span>
                    </div>
                    {!isViewer && (
                      <div className="flex gap-2 flex-shrink-0">
                        <Button size="sm" variant="outline" onClick={() => openCheckOutDialog(full, bk.check_out_date)} className="text-red-700 border-red-400 hover:bg-red-100">
                          Check out
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openExtendDialog(full)}>
                          Extend
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <Card className="earms-card">
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
              <Input
                placeholder="Search by guest, booking # or room..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 earms-input"
                data-testid="search-bookings"
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-48" data-testid="status-filter">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="confirmed">Confirmed</SelectItem>
                <SelectItem value="checked_in">Checked In</SelectItem>
                <SelectItem value="checked_out">Checked Out</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Bookings List */}
      <Card className="earms-card">
        <CardContent className="p-0">
          {filteredBookings.length === 0 ? (
            <div className="text-center py-12" data-testid="no-bookings">
              <CalendarCheck size={48} className="mx-auto text-slate-300 mb-4" />
              <p className="text-slate-500">No bookings found</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table" data-testid="bookings-table">
                <thead>
                  <tr>
                    <th>Booking #</th>
                    <th>Guest</th>
                    <th>Room</th>
                    <th>Check-in</th>
                    <th>Check-out</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBookings.map((booking) => (
                    <tr key={booking.id} data-testid={`booking-row-${booking.id}`}>
                      <td className="font-medium text-slate-800">{booking.booking_number}</td>
                      <td>
                        <div>{booking.guest_name}</div>
                        {booking.is_org !== undefined && (
                          <div className="flex items-center gap-1 mt-1">
                            <span className={`text-xs px-1.5 py-0.5 rounded ${booking.is_org ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                              {booking.is_org ? "Org" : "Non-Org"}
                            </span>
                            {booking.org_color && (
                              <span className="text-xs px-1.5 py-0.5 rounded bg-purple-100 text-purple-700">
                                {booking.org_color}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        <Badge variant="outline">{getRoomDisplay(booking)}</Badge>
                        <span className="text-xs text-slate-500 ml-1">{getRoomCategories(booking)}</span>
                      </td>
                      <td>{format(parseISO(booking.check_in_date), "dd MMM yyyy")}</td>
                      <td>{format(parseISO(booking.check_out_date), "dd MMM yyyy")}</td>
                      <td>
                        <span className="font-medium">{fmtINR(booking.total_amount, 0)}</span>
                        {booking.special_rates && (
                          <span className="text-xs block text-purple-700" title={booking.special_rate_reason || ""}>Special rate</span>
                        )}
                        {user?.role === "admin" && booking.status !== "cancelled" && (
                          <button type="button" onClick={() => handleSpecialRate(booking)}
                            className="text-xs text-purple-600 underline block" data-testid={`special-rate-${booking.id}`}>
                            {booking.special_rates ? "Change rate" : "Set special rate"}
                          </button>
                        )}
                        {booking.balance_amount > 0 && (
                          <span className="text-xs text-amber-600 block">Due: {fmtINR(booking.balance_amount, 0)}</span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-1 flex-wrap">
                          {getStatusBadge(booking.status)}
                          {booking.is_amended && (
                            <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700 border border-red-300 uppercase tracking-wide">Amended</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="flex gap-2 flex-wrap">
                          {booking.status === "confirmed" && (
                            <>
                              <Button size="sm" variant="outline"
                                onClick={() => openCheckInDialog(booking)}
                                disabled={isViewer}
                                className="text-emerald-600 border-emerald-200 hover:bg-emerald-50 disabled:opacity-50 disabled:cursor-not-allowed"
                                title={isViewer ? "Viewers cannot check in guests" : (earlyArrivalDays(booking) > 0 ? `Early arrival: check-in moves to today (${earlyArrivalDays(booking)} day(s) before the booked date)` : 'Check In')}
                                data-testid={`checkin-btn-${booking.id}`}>
                                <SignIn size={16} className="mr-1" />Check In
                              </Button>
                              <Button size="sm" variant="outline"
                                onClick={() => handleOpenAmend(booking)}
                                className="text-blue-600 border-blue-200 hover:bg-blue-50"
                                disabled={isViewer}
                                title={isViewer ? "Viewers cannot amend bookings" : "Amend booking (dates, rooms, party)"}
                                data-testid={`amend-btn-${booking.id}`}>
                                <NotePencil size={16} className="mr-1" />Amend
                              </Button>
                              <Button size="sm" variant="outline"
                                onClick={() => openCancelDialog(booking)}
                                className="text-red-600 border-red-200 hover:bg-red-50"
                                disabled={isViewer}
                                title={isViewer ? "Viewers cannot cancel bookings" : "Cancel booking"}
                                data-testid={`cancel-btn-${booking.id}`}>
                                <X size={16} />
                              </Button>
                            </>
                          )}
                          {booking.status === "checked_in" && (
                            <>
                              <Button size="sm" variant="outline"
                                onClick={() => { setSelectedBooking(booking); setShowCheckOut(true); }}
                                className="text-blue-600 border-blue-200 hover:bg-blue-50"
                                disabled={isViewer}
                                title={isViewer ? "Viewers cannot check out guests" : "Check out"}
                                data-testid={`checkout-btn-${booking.id}`}>
                                <SignOut size={16} className="mr-1" />Check Out
                              </Button>
                              <Button size="sm" variant="outline"
                                onClick={() => openExtendDialog(booking)}
                                className="text-emerald-600 border-emerald-200 hover:bg-emerald-50"
                                disabled={isViewer}
                                title={isViewer ? "Viewers cannot extend stays" : "Extend stay"}
                                data-testid={`extend-btn-${booking.id}`}>
                                <ArrowsOut size={16} className="mr-1" />Extend
                              </Button>
                              <Button size="sm" variant="outline"
                                onClick={() => {
                                  const result = generateCheckoutReceipt(booking, settings);
                                  showPDFNotification(result, "Receipt Generated");
                                }}
                                className="text-purple-600 border-purple-200 hover:bg-purple-50"
                                title="Print Bill"
                                data-testid={`print-bill-btn-${booking.id}`}>
                                <FilePdf size={16} className="mr-1" />Bill
                              </Button>
                            </>
                          )}
                          {/* Receipt download for checked-out bookings */}
                          {booking.status === "checked_out" && (
                            <Button size="sm" variant="outline"
                              onClick={() => {
                                const result = generateCheckoutReceipt(booking, settings);
                                showPDFNotification(result, "Receipt Downloaded", true);
                              }}
                              className="text-purple-600 border-purple-200 hover:bg-purple-50"
                              title="Download checkout receipt">
                              <FilePdf size={16} className="mr-1" />Receipt
                            </Button>
                          )}
                          {/* Delete button - available for all statuses */}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openDeleteDialog(booking)}
                            className="text-slate-600 border-slate-300 hover:bg-slate-100"
                            title="Permanently delete this booking"
                            data-testid={`delete-btn-${booking.id}`}>
                            <Trash size={16} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog open={showNewBooking} onOpenChange={(open) => { 
        if (!open) {
          resetBookingForm(); 
        }
        setShowNewBooking(open);
      }}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto" data-testid="new-booking-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarCheck size={24} className="text-blue-500" />
              New Booking
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-6 py-4">
            {/* Section 1: Guest Details */}
            <div>
              <h3 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-blue-500 text-white text-sm flex items-center justify-center">1</div>
                <User size={18} /> Guest Details
              </h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Guest Name *</Label>
                  <Input value={bookingForm.guest_name} onChange={(e) => setBookingForm({...bookingForm, guest_name: e.target.value})} onFocus={(e) => e.target.select()} placeholder="Full name" className="earms-input mt-1" data-testid="input-guest-name" />
                </div>
                <div>
                  <Label>Mobile Number</Label>
                  <Input 
                    value={bookingForm.guest_contact} 
                    onChange={(e) => handleBookingPhoneChange(e.target.value)} 
                    onFocus={(e) => e.target.select()} 
                    placeholder="10-digit mobile number" 
                    className={`earms-input mt-1 ${bookingPhoneError ? 'border-red-500' : ''}`}
                    data-testid="input-guest-contact" 
                    maxLength={11}
                  />
                  {bookingPhoneError && <p className="text-xs text-red-500 mt-1">{bookingPhoneError}</p>}
                  <p className="text-xs text-slate-500 mt-1">For WhatsApp booking confirmation</p>
                </div>
                
                {/* NEW: Organization Classification */}
                <div className="col-span-2">
                  <div className="flex items-center space-x-2">
                    <input
                      type="checkbox"
                      id="is-org"
                      checked={bookingForm.is_org}
                      onChange={(e) => setBookingForm({...bookingForm, is_org: e.target.checked, org_color: e.target.checked ? bookingForm.org_color : ""})}
                      className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                      data-testid="checkbox-is-org"
                    />
                    <Label htmlFor="is-org" className="cursor-pointer">Organization Guest</Label>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">Check if guest belongs to the organization</p>
                </div>

                {/* Color Dropdown - Only show if Org guest */}
                {bookingForm.is_org && (
                  <div>
                    <Label>Color Category</Label>
                    <Select value={bookingForm.org_color} onValueChange={(v) => setBookingForm({...bookingForm, org_color: v})}>
                      <SelectTrigger className="earms-input mt-1" data-testid="select-org-color">
                        <SelectValue placeholder="Select color (optional)" />
                      </SelectTrigger>
                      <SelectContent>
                        {colors.map(color => <SelectItem key={color} value={color}>{color}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-slate-500 mt-1">Can be filled at check-in if unknown</p>
                  </div>
                )}

                <div>
                  <Label>Number of Rooms *</Label>
                  <Input type="number" min="1" value={bookingForm.num_rooms} onChange={(e) => setBookingForm({...bookingForm, num_rooms: parseInt(e.target.value) || 1})} onFocus={(e) => e.target.select()} className="earms-input mt-1" data-testid="input-num-rooms" />
                </div>
              </div>

              {/* NEW: Total Members and Age Fields */}
              <div className="mt-4 p-4 bg-blue-50 rounded-lg border border-blue-200">
                <h4 className="font-medium text-blue-800 mb-3 text-sm">👥 Party Composition</h4>
                <div className="grid grid-cols-2 gap-4 mb-3">
                  <div>
                    <Label className="text-sm">Total Members (including self) *</Label>
                    <Input 
                      type="number" 
                      min="1" 
                      max="20"
                      value={bookingForm.total_members} 
                      onChange={(e) => {
                        const count = parseInt(e.target.value) || 1;
                        const ages = Array(count).fill(0);
                        setBookingForm({...bookingForm, total_members: count, member_ages: ages});
                      }}
                      onFocus={(e) => e.target.select()} 
                      className="earms-input mt-1" 
                      data-testid="input-total-members" 
                    />
                    <p className="text-xs text-blue-600 mt-1">Total people in your party</p>
                  </div>
                </div>
                
                {/* Dynamic Age Fields */}
                {bookingForm.total_members > 0 && (
                  <div>
                    <Label className="text-xs text-slate-700 font-medium">Ages of all members:</Label>
                    <div className="grid grid-cols-5 gap-2 mt-2">
                      {bookingForm.member_ages.map((age, idx) => (
                        <div key={idx}>
                          <Input 
                            type="number" 
                            min="0" 
                            max="120"
                            value={age || ""} 
                            onChange={(e) => {
                              const newAges = [...bookingForm.member_ages];
                              newAges[idx] = parseInt(e.target.value) || 0;
                              setBookingForm({...bookingForm, member_ages: newAges});
                            }}
                            onFocus={(e) => e.target.select()} 
                            placeholder={`M${idx + 1}`}
                            className="earms-input text-sm h-9 text-center" 
                            data-testid={`input-age-${idx}`} 
                          />
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-slate-500 mt-2">M1 = Member 1 (usually the guest), M2 = Member 2, etc.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Section 2: Stay Dates */}
            <div>
              <h3 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-blue-500 text-white text-sm flex items-center justify-center">2</div>
                <CalendarBlank size={18} /> Stay Dates
              </h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Check-in Date *</Label>
                  <Popover open={checkInOpen} onOpenChange={setCheckInOpen}>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="w-full earms-input justify-start mt-1" data-testid="select-checkin-date">
                        <CalendarBlank className="mr-2" size={18} />
                        {bookingForm.check_in_date ? format(bookingForm.check_in_date, "dd MMM yyyy") : "Select date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={bookingForm.check_in_date}
                        onSelect={(date) => {
                          setBookingForm({...bookingForm, check_in_date: date, check_out_date: null, room_ids: []});
                          setCheckInOpen(false);
                        }}
                        disabled={(date) => {
                          // P3: Allow past dates in migration mode
                          const migrationMode = localStorage.getItem("migration_mode") === "true";
                          if (migrationMode) return false; // No restriction in migration mode
                          return date < new Date(new Date().setHours(0,0,0,0));
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                <div>
                  <Label>Check-out Date *</Label>
                  <Popover open={checkOutOpen} onOpenChange={setCheckOutOpen}>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="w-full earms-input justify-start mt-1" data-testid="select-checkout-date" disabled={!bookingForm.check_in_date}>
                        <CalendarBlank className="mr-2" size={18} />
                        {bookingForm.check_out_date ? format(bookingForm.check_out_date, "dd MMM yyyy") : "Select date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={bookingForm.check_out_date}
                        onSelect={(date) => {
                          setBookingForm({...bookingForm, check_out_date: date, room_ids: []});
                          setCheckOutOpen(false);
                        }}
                        disabled={(date) => date <= (bookingForm.check_in_date || new Date())}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
              {bookingForm.check_in_date && bookingForm.check_out_date && (
                <div className="mt-2 p-2 bg-blue-50 rounded-lg text-sm text-blue-700">
                  Stay Duration: {nights} night(s)
                </div>
              )}
            </div>

            {/* Section 3: Room Selection */}
            <div>
              <h3 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                <div className={`w-6 h-6 rounded-full text-white text-sm flex items-center justify-center ${bookingForm.check_in_date && bookingForm.check_out_date ? 'bg-blue-500' : 'bg-slate-300'}`}>3</div>
                <Bed size={18} /> Room Selection
              </h3>
              {!bookingForm.check_in_date || !bookingForm.check_out_date ? (
                <div className="p-4 bg-slate-50 rounded-xl text-center text-slate-500">
                  Please select check-in and check-out dates first
                </div>
              ) : loadingRooms ? (
                <div className="p-4 bg-slate-50 rounded-xl text-center text-slate-500 flex items-center justify-center gap-2">
                  <SpinnerGap size={20} className="animate-spin" />
                  Checking room availability...
                </div>
              ) : availableRooms.length === 0 ? (
                <div className="p-4 bg-red-50 rounded-xl text-center text-red-600">
                  No rooms available for selected dates. Please try different dates.
                </div>
              ) : availableRooms.length < bookingForm.num_rooms ? (
                <div className="p-4 bg-amber-50 rounded-xl text-center text-amber-600">
                  Only {availableRooms.length} room(s) available. You requested {bookingForm.num_rooms} room(s).
                </div>
              ) : (
                <>
                  <div className="p-3 bg-blue-50 rounded-lg mb-3 flex items-center justify-between">
                    <p className="text-sm text-blue-700 font-medium">
                      Select {bookingForm.num_rooms} room(s) — {bookingForm.room_ids.length} of {bookingForm.num_rooms} selected
                      {!bookingForm.is_org && <span className="ml-2 text-orange-600 font-semibold">(Non-Org rates apply)</span>}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowRoomSegmentSelector(true)}
                      className="flex items-center gap-2 text-xs bg-white"
                    >
                      <CalendarBlank size={14} />
                      Mix & Match Rooms
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-56 overflow-y-auto p-1">
                    {availableRooms.map((room) => {
                      const isSelected = bookingForm.room_ids.includes(room.id);
                      const roomRate = getRoomRate(settings, bookingForm.check_in_date, bookingForm.is_org, room.category);
                      const rate = roomRate.rent + roomRate.licenseFee;
                      return (
                        <div
                          key={room.id}
                          onClick={() => toggleRoomSelection(room.id)}
                          className={`p-3 rounded-xl border-2 cursor-pointer transition-all ${isSelected ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:border-blue-300 bg-white'}`}
                          data-testid={`room-option-${room.id}`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-bold text-slate-800">{room.room_number}</span>
                            {isSelected && <CheckSquare size={20} className="text-blue-500" weight="fill" />}
                          </div>
                          <div className="text-xs text-slate-500">{room.category}</div>
                          <div className="text-sm font-medium text-emerald-600">{fmtINR(rate, 0)}/night</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <div className="p-3 bg-blue-50 rounded-lg text-center">
                      <div className="text-sm text-blue-600">Cat I Available</div>
                      <div className="text-xl font-bold text-blue-800">{availableRooms.filter(r => r.category === "Cat I").length}</div>
                    </div>
                    <div className="p-3 bg-purple-50 rounded-lg text-center">
                      <div className="text-sm text-purple-600">Cat II Available</div>
                      <div className="text-xl font-bold text-purple-800">{availableRooms.filter(r => r.category === "Cat II").length}</div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Section 4: Advance Amount + Payment */}
            {bookingForm.room_ids.length === bookingForm.num_rooms && bookingForm.room_ids.length > 0 && (
              <div>
                <h3 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-blue-500 text-white text-sm flex items-center justify-center">4</div>
                  <CurrencyInr size={18} /> Advance Payment
                </h3>

                {/* Bank / UPI Details - ALWAYS VISIBLE (for refunds if cancelled) */}
                <div className="p-4 bg-blue-50 rounded-xl border border-blue-200 mb-4">
                  <h4 className="font-semibold text-blue-800 mb-2 flex items-center gap-2">
                    <Bank size={16} className="text-blue-600" /> Bank / UPI Details (for refund if cancelled)
                  </h4>
                  <p className="text-xs text-blue-700 mb-3">These details will be used for refunds in case of cancellation</p>
                  
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Bank Name</Label>
                      <Input value={bookingForm.bank_name} onChange={(e) => setBookingForm({...bookingForm, bank_name: e.target.value})}
                        onFocus={(e) => e.target.select()} placeholder="e.g., State Bank of India" className="earms-input mt-1 bg-white" data-testid="input-booking-bank-name" />
                    </div>
                    <div>
                      <Label>IFSC Code</Label>
                      <Input 
                        value={bookingForm.bank_ifsc} 
                        onChange={(e) => {
                          const value = toUpperCase(e.target.value);
                          setBookingForm({...bookingForm, bank_ifsc: value});
                          setBookingIfscError(value && !validateIFSC(value) ? "Invalid IFSC format (e.g., SBIN0001234)" : "");
                        }}
                        onFocus={(e) => e.target.select()} 
                        placeholder="e.g., SBIN0001234" 
                        className={`earms-input mt-1 bg-white ${bookingIfscError ? 'border-red-500' : ''}`}
                        data-testid="input-booking-bank-ifsc" 
                        maxLength={11}
                      />
                      {bookingIfscError && <p className="text-xs text-red-500 mt-1">{bookingIfscError}</p>}
                    </div>
                    <div>
                      <Label>Account Number</Label>
                      <Input value={bookingForm.bank_account} onChange={(e) => setBookingForm({...bookingForm, bank_account: e.target.value})}
                        onFocus={(e) => e.target.select()} placeholder="Bank account number" className="earms-input mt-1 bg-white" data-testid="input-booking-bank-account" />
                    </div>
                    <div>
                      <Label>UPI ID</Label>
                      <Input value={bookingForm.upi_id} onChange={(e) => setBookingForm({...bookingForm, upi_id: e.target.value})}
                        onFocus={(e) => e.target.select()} placeholder="e.g., name@upi" className="earms-input mt-1 bg-white" data-testid="input-booking-upi-id" />
                    </div>
                    <div>
                      <Label>UPI Phone</Label>
                      <Input 
                        value={bookingForm.upi_phone} 
                        onChange={(e) => {
                          const formatted = formatIndianPhone(e.target.value);
                          setBookingForm({...bookingForm, upi_phone: formatted});
                          setUpiPhoneError(formatted && !validateIndianPhone(formatted) ? "Enter a valid 10-digit Indian mobile number" : "");
                        }}
                        onFocus={(e) => e.target.select()} 
                        placeholder="10-digit mobile" 
                        className={`earms-input mt-1 bg-white ${upiPhoneError ? 'border-red-500' : ''}`}
                        data-testid="input-booking-upi-phone" 
                        maxLength={11}
                      />
                      {upiPhoneError && <p className="text-xs text-red-500 mt-1">{upiPhoneError}</p>}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Advance Paid (₹)</Label>
                    <Input
                      type="number"
                      value={bookingForm.advance_paid}
                      onChange={(e) => { setAdvanceTouched(true); setBookingForm({...bookingForm, advance_paid: parseFloat(e.target.value) || 0}); }}
                      onFocus={(e) => e.target.select()}
                      className="earms-input mt-1"
                      data-testid="input-advance"
                    />
                    {(() => {
                      const today = new Date();
                      today.setHours(0, 0, 0, 0);
                      const checkInDate = bookingForm.check_in_date ? new Date(bookingForm.check_in_date) : null;
                      if (checkInDate) checkInDate.setHours(0, 0, 0, 0);
                      const isSameDay = checkInDate && checkInDate.getTime() === today.getTime();
                      
                      return isSameDay ? (
                        <p className="text-xs text-green-600 font-semibold mt-1">✓ Same-day booking - No advance required</p>
                      ) : (
                        <p className="text-xs text-slate-500 mt-1">Default: {fmtINR(settings?.default_advance_amount || 400, 0)} × {bookingForm.num_rooms} room(s)</p>
                      );
                    })()}
                  </div>
                  <div>
                    <Label>Payment Mode *</Label>
                    <Select value={bookingForm.payment_mode} onValueChange={(v) => setBookingForm({...bookingForm, payment_mode: v, payment_id: ""})}>
                      <SelectTrigger className="earms-input mt-1" data-testid="select-payment-mode">
                        <SelectValue placeholder="Select mode" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="upi">UPI</SelectItem>
                        <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                        <SelectItem value="card">Card</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Simplified payment detail fields (bank details already captured above) */}
                {bookingForm.payment_mode === "cash" && (
                  <div className="mt-3">
                    <Label>Cash Receipt Number *</Label>
                    <Input value={bookingForm.payment_id} onChange={(e) => setBookingForm({...bookingForm, payment_id: e.target.value})}
                      onFocus={(e) => e.target.select()} placeholder="Receipt / Voucher number" className="earms-input mt-1" data-testid="input-payment-id" />
                  </div>
                )}

                {bookingForm.payment_mode === "card" && (
                  <div className="mt-3">
                    <Label>Card Transaction Reference *</Label>
                    <Input value={bookingForm.payment_id} onChange={(e) => setBookingForm({...bookingForm, payment_id: e.target.value})}
                      onFocus={(e) => e.target.select()} placeholder="Card approval / transaction ID" className="earms-input mt-1" data-testid="input-payment-id" />
                  </div>
                )}

                {bookingForm.payment_mode === "upi" && (
                  <div className="mt-3">
                    <Label>UPI Transaction ID *</Label>
                    <Input value={bookingForm.payment_id} onChange={(e) => setBookingForm({...bookingForm, payment_id: e.target.value})}
                      onFocus={(e) => e.target.select()} placeholder="UPI Transaction/Reference ID" className="earms-input mt-1" data-testid="input-upi-transaction-id" />
                  </div>
                )}

                {bookingForm.payment_mode === "bank_transfer" && (
                  <div className="mt-3">
                    <Label>Bank Transfer Reference *</Label>
                    <Input value={bookingForm.payment_id} onChange={(e) => setBookingForm({...bookingForm, payment_id: e.target.value})}
                      onFocus={(e) => e.target.select()} placeholder="NEFT/IMPS/RTGS reference" className="earms-input mt-1" data-testid="input-payment-id" />
                  </div>
                )}

                {/* Booking amount summary */}
                {selectedRooms.length > 0 && (
                  <div className="mt-4 p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-sm">
                    <div className="flex justify-between mb-1">
                      <span className="text-slate-600">Rooms: {selectedRooms.map(r => r.room_number).join(", ")}</span>
                      <span className="font-medium">{fmtINR(totalRoomRate, 0)}/night × {nights} nights</span>
                    </div>
                    <div className="flex justify-between font-semibold text-amber-700 border-t border-emerald-200 pt-1 mt-1">
                      <span>Balance at Checkout:</span>
                      <span>{fmtINR((totalRoomRate * nights) - bookingForm.advance_paid, 0)}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowNewBooking(false)} data-testid="cancel-booking-form">Cancel</Button>
            <Button
              onClick={handleCreateBooking}
              className="earms-btn-primary"
              data-testid="submit-booking"
              disabled={
                !bookingForm.guest_name || 
                bookingForm.room_ids.length !== bookingForm.num_rooms || 
                !bookingForm.check_in_date || 
                !bookingForm.check_out_date || 
                (bookingForm.advance_paid > 0 && (!bookingForm.payment_mode || !isPaymentDetailsFilled()))
              }
            >
              Create Booking{bookingForm.num_rooms > 1 ? ` (${bookingForm.num_rooms} Rooms)` : ''}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== CHECK-IN DIALOG ===== */}
      <Dialog open={showCheckIn} onOpenChange={(open) => {
        if (!open) { 
          setSelectedBooking(null); 
          resetActionForm(); 
          setPhoneError("");
          setRoomGuestMapping([]);
        } else if (open && selectedBooking?.guest_contact) {
          // Pre-populate phone from booking data only when explicitly opening
          const phoneOnly = selectedBooking.guest_contact.replace(/^\+91\s*/, "").replace(/\s/g, "");
          const formatted = formatIndianPhone(phoneOnly);
          setActionForm(prev => ({ ...prev, guest_contact: formatted }));
        }
        setShowCheckIn(open);
      }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="checkin-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SignIn size={24} className="text-emerald-500" />
              Check-In Guest
            </DialogTitle>
          </DialogHeader>
          {selectedBooking && (
            <div className="space-y-5 py-4">

              {/* Booking Summary */}
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                <p className="font-semibold text-emerald-800 text-lg">{selectedBooking.guest_name}</p>
                {selectedBooking.is_org !== undefined && (
                  <div className="flex items-center gap-2 mt-1 mb-2">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${selectedBooking.is_org ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                      {selectedBooking.is_org ? "Organization" : "Non-Org"}
                    </span>
                    {selectedBooking.org_color && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                        {selectedBooking.org_color}
                      </span>
                    )}
                  </div>
                )}
                <p className="text-sm text-emerald-600">Room {getRoomDisplay(selectedBooking)} · {getRoomCategories(selectedBooking)}</p>
                <p className="text-sm text-emerald-600">{format(parseISO(selectedBooking.check_in_date), "dd MMM yyyy")} → {format(parseISO(selectedBooking.check_out_date), "dd MMM yyyy")}</p>
              </div>

              {/* Staff Member */}
              <div>
                <Label>Staff Member *</Label>
                <Select value={actionForm.staff_id} onValueChange={(v) => setActionForm({...actionForm, staff_id: v})}>
                  <SelectTrigger className="earms-input mt-1" data-testid="select-staff-checkin">
                    <SelectValue placeholder="Select staff" />
                  </SelectTrigger>
                  <SelectContent>
                    {staff.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name} ({s.staff_type})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Extra Beds */}
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200">
                <Label className="font-semibold text-amber-800">Extra Beds Required</Label>
                <p className="text-xs text-amber-600 mb-2">Just a note for now — ₹75 per bed per day is charged at check-out for the days actually used</p>
                <div className="flex items-center gap-3">
                  <Input type="number" min="0" max="5" value={actionForm.extra_beds}
                    onChange={(e) => setActionForm({...actionForm, extra_beds: parseInt(e.target.value) || 0})}
                    onFocus={(e) => e.target.select()} className="earms-input w-24" data-testid="input-extra-beds-checkin" />
                </div>
              </div>

              {/* Personal Details */}
              <div>
                <h4 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                  <User size={16} className="text-blue-500" /> Personal Details
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Mobile Number</Label>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-sm font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-2 rounded-md">+91</span>
                      <Input value={actionForm.guest_contact} onChange={(e) => handleCheckinPhoneChange(e.target.value)}
                        onFocus={(e) => e.target.select()} placeholder="XXXXX XXXXX"
                        className={`earms-input flex-1 ${phoneError ? "border-red-400" : ""}`} maxLength={11} data-testid="input-checkin-phone" />
                    </div>
                    {phoneError && <p className="text-xs text-red-500 mt-1">{phoneError}</p>}
                  </div>
                  <div>
                    <Label>Age</Label>
                    <Input type="number" min="18" max="100" value={actionForm.guest_age}
                      onChange={(e) => setActionForm({...actionForm, guest_age: e.target.value})}
                      onFocus={(e) => e.target.select()} className="earms-input mt-1" data-testid="input-checkin-age" />
                  </div>
                  <div>
                    <Label>Sex</Label>
                    <Select value={actionForm.guest_sex} onValueChange={(v) => setActionForm({...actionForm, guest_sex: v})}>
                      <SelectTrigger className="earms-input mt-1" data-testid="select-checkin-sex"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="M">Male</SelectItem>
                        <SelectItem value="F">Female</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  {/* Color Category for Org guests */}
                  {selectedBooking?.is_org && (
                    <div>
                      <Label>Color Category</Label>
                      <Select value={actionForm.org_color} onValueChange={(v) => setActionForm({...actionForm, org_color: v})}>
                        <SelectTrigger className="earms-input mt-1" data-testid="select-checkin-org-color"><SelectValue placeholder="Select color" /></SelectTrigger>
                        <SelectContent>
                          {colors.map(color => <SelectItem key={color} value={color}>{color}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-slate-500 mt-1">Organization color classification</p>
                    </div>
                  )}
                  
                  <div>
                    <Label>Address</Label>
                    <Input value={actionForm.guest_address} onChange={(e) => setActionForm({...actionForm, guest_address: e.target.value})}
                      onFocus={(e) => e.target.select()} placeholder="Permanent/Contact address" className="earms-input mt-1" data-testid="input-checkin-address" />
                  </div>
                </div>
              </div>

              {/* Alternate Contacts (Optional) */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="font-semibold text-slate-700 flex items-center gap-2">
                    <Phone size={16} className="text-slate-500" /> Alternate Contacts
                    <span className="text-xs font-normal text-slate-400">(Optional)</span>
                  </h4>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setActionForm(prev => ({
                        ...prev,
                        alt_contacts: [...prev.alt_contacts, { name: "", mobile: "" }]
                      }));
                      setAltContactErrors(prev => [...prev, ""]);
                    }}
                    className="text-xs h-8"
                    data-testid="add-alt-contact-btn"
                  >
                    + Add Contact
                  </Button>
                </div>
                {actionForm.alt_contacts.length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-2">No alternate contacts added</p>
                )}
                {actionForm.alt_contacts.map((contact, idx) => (
                  <div key={idx} className="flex gap-2 items-start mb-3">
                    <div className="flex-1">
                      <Input
                        placeholder="Contact name"
                        value={contact.name}
                        onChange={(e) => {
                          const updated = [...actionForm.alt_contacts];
                          updated[idx] = { ...updated[idx], name: e.target.value };
                          setActionForm(prev => ({ ...prev, alt_contacts: updated }));
                        }}
                        className="earms-input mb-1"
                        data-testid={`input-alt-contact-name-${idx}`}
                      />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-2 rounded-md whitespace-nowrap">+91</span>
                        <Input
                          placeholder="XXXXX XXXXX"
                          maxLength={11}
                          value={contact.mobile}
                          onChange={(e) => {
                            const formatted = formatIndianPhone(e.target.value);
                            const updated = [...actionForm.alt_contacts];
                            updated[idx] = { ...updated[idx], mobile: formatted };
                            setActionForm(prev => ({ ...prev, alt_contacts: updated }));
                            const errs = [...altContactErrors];
                            const clean = formatted.replace(/\s/g, "");
                            errs[idx] = clean && !validateIndianPhone(clean) ? "Invalid number" : "";
                            setAltContactErrors(errs);
                          }}
                          className={`earms-input flex-1 ${altContactErrors[idx] ? "border-red-400" : ""}`}
                          data-testid={`input-alt-contact-mobile-${idx}`}
                        />
                      </div>
                      {altContactErrors[idx] && <p className="text-xs text-red-500 mt-1">{altContactErrors[idx]}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActionForm(prev => ({
                          ...prev,
                          alt_contacts: prev.alt_contacts.filter((_, i) => i !== idx)
                        }));
                        setAltContactErrors(prev => prev.filter((_, i) => i !== idx));
                      }}
                      className="text-slate-400 hover:text-red-500 transition-colors mt-2"
                      data-testid={`remove-alt-contact-${idx}`}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>

              {/* Toiletry Kits Issued */}
              {toiletryItems.length > 0 && (
                <div className="p-4 bg-teal-50 rounded-xl border border-teal-200">
                  <h4 className="font-semibold text-teal-700 flex items-center gap-2 mb-3">
                    <Package size={16} className="text-teal-500" /> Toiletry Kits Issued
                    <span className="text-xs font-normal text-slate-400">(Optional)</span>
                  </h4>
                  <div className="flex gap-3">
                    <div className="flex-1">
                      <Label className="text-xs text-slate-600">Item</Label>
                      <Select value={actionForm.toiletry_kits_item_id} onValueChange={v => setActionForm(prev => ({ ...prev, toiletry_kits_item_id: v }))}>
                        <SelectTrigger className="earms-input mt-1">
                          <SelectValue placeholder="Select item" />
                        </SelectTrigger>
                        <SelectContent>
                          {toiletryItems.map(item => (
                            <SelectItem key={item.id} value={item.id}>{item.name} (Stock: {item.quantity})</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="w-28">
                      <Label className="text-xs text-slate-600">Qty Issued</Label>
                      <Input
                        type="number" min="0"
                        value={actionForm.toiletry_kits_qty || ""}
                        onChange={e => setActionForm(prev => ({ ...prev, toiletry_kits_qty: parseInt(e.target.value) || 0 }))}
                        className="earms-input mt-1"
                        placeholder="0"
                        data-testid="input-toiletry-kits-qty"
                      />
                    </div>
                  </div>
                  {actionForm.toiletry_kits_qty > 0 && !actionForm.toiletry_kits_item_id && (
                    <p className="text-xs text-amber-600 mt-2">Select item to record consumption</p>
                  )}
                </div>
              )}

              {/* Service Details section removed - no longer capturing defense information */}

              {/* P2: Room Assignment Modification */}
              <div className="p-4 bg-amber-50 rounded-xl border border-amber-300">
                <div className="flex justify-between items-center mb-3">
                  <h4 className="font-semibold text-amber-800 flex items-center gap-2">
                    <ArrowsClockwise size={18} className="text-amber-600" weight="fill" /> Room Assignments
                  </h4>
                  <Button
                    type="button"
                    variant={showRoomModification ? "default" : "outline"}
                    size="sm"
                    onClick={toggleRoomModification}
                    className="text-xs"
                  >
                    {showRoomModification ? "Cancel Changes" : "Modify Rooms"}
                  </Button>
                </div>

                {!showRoomModification ? (
                  // Show current room assignments
                  <div className="space-y-2">
                    <p className="text-xs text-amber-700 mb-2">Current room assignments for this booking:</p>
                    <div className="grid grid-cols-2 gap-2">
                      {roomGuestMapping.map((room, idx) => (
                        <div key={idx} className="p-2 bg-white rounded border border-amber-200 text-sm">
                          <span className="font-semibold">Room {room.room_number}</span>
                          <span className="text-slate-500 ml-2">({room.room_category})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  // Show room modification interface
                  <div className="space-y-3">
                    <p className="text-xs text-amber-700 mb-2">
                      <WarningCircle size={14} className="inline mr-1" weight="fill" />
                      Select new rooms from available options. Only vacant rooms for the booking dates are shown.
                    </p>
                    
                    {roomGuestMapping.map((room, idx) => {
                      const currentRoomId = modifiedRoomIds[idx] || room.room_id;
                      const isChanged = currentRoomId !== selectedBooking.room_ids[idx];
                      
                      return (
                        <div key={idx} className={`p-3 rounded-lg border ${isChanged ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-slate-200'}`}>
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <Label className="text-xs font-semibold">
                                Room {idx + 1} Assignment {isChanged && <span className="text-emerald-600 ml-1">(Changed)</span>}
                              </Label>
                              <Select 
                                value={currentRoomId} 
                                onValueChange={(newRoomId) => handleRoomChange(currentRoomId, newRoomId)}
                              >
                                <SelectTrigger className="earms-input mt-1 text-sm h-9">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {availableRoomsForCheckIn.map(r => (
                                    <SelectItem key={r.id} value={r.id}>
                                      Room {r.room_number} ({r.category}) - {r.status === "AVAILABLE" ? "✓ Available" : "Currently Assigned"}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    
                    <Button
                      type="button"
                      onClick={applyRoomChanges}
                      className="w-full bg-emerald-500 hover:bg-emerald-600 text-sm"
                      disabled={JSON.stringify(modifiedRoomIds) === JSON.stringify(selectedBooking.room_ids)}
                    >
                      Apply Room Changes
                    </Button>
                  </div>
                )}
              </div>

              {/* Room Assignment - REDESIGNED with inline family members */}
              <div className="p-4 bg-blue-50 border-2 border-blue-300 rounded-xl">
                <h4 className="font-semibold text-blue-800 mb-3 flex items-center gap-2">
                  <Bed size={18} className="text-blue-600" weight="fill" /> Room-Wise Guest Assignment
                </h4>
                <p className="text-xs text-blue-700 mb-4 bg-blue-100 p-2 rounded-md">
                  <WarningCircle size={14} className="inline mr-1" weight="fill" />
                  Assign <strong>Self</strong> to one room and add family members to each room. If any family member lacks an <strong>Org Card</strong>, that room will be charged at <strong>Non-Org rates</strong>.
                </p>
                
                {roomGuestMapping.map((room, roomIdx) => {
                  const guestCount = (room.has_self ? 1 : 0) + room.family_members.length;
                  
                  return (
                    <div key={roomIdx} className="mb-4 p-4 bg-white rounded-lg border border-blue-200">
                      <div className="flex justify-between items-center mb-3">
                        <div>
                          <h5 className="font-bold text-slate-800">Room {room.room_number}</h5>
                          <p className="text-xs text-slate-600">
                            {room.room_category} → Charging at: 
                            <span className={room.charge_category === "Non-Org" ? "text-red-600 font-bold ml-1" : "text-emerald-600 font-bold ml-1"}>
                              {room.charge_category}
                            </span>
                          </p>
                        </div>
                        <Badge variant={room.charge_category === "Non-Org" ? "destructive" : "default"}>
                          {guestCount} Guest{guestCount !== 1 ? "s" : ""}
                        </Badge>
                      </div>

                      {/* Self Assignment (Checkbox) */}
                      <div className="mb-3 p-2 bg-slate-50 rounded border border-slate-200">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={room.has_self}
                            onChange={() => toggleSelfInRoom(roomIdx)}
                            className="h-4 w-4"
                          />
                          <span className="text-sm font-medium text-slate-700">
                            {selectedBooking?.guest_name || "Guest"} (Self)
                          </span>
                        </label>
                        {room.has_self && selectedBooking?.is_org && !actionForm.org_color && (
                          <p className="text-xs text-amber-600 mt-1 ml-6">💡 Tip: Select Color for Org guest in Personal Details section above</p>
                        )}
                      </div>

                      {/* Family Members in this room */}
                      <div className="space-y-3">
                        {room.family_members.map((member, memberIdx) => (
                          <div key={memberIdx} className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                            <div className="flex justify-between items-center mb-2">
                              <span className="text-sm font-medium text-slate-700">Family Member {memberIdx + 1}</span>
                              <Button 
                                type="button" 
                                variant="ghost" 
                                size="sm" 
                                onClick={() => removeFamilyMemberFromRoom(roomIdx, memberIdx)} 
                                className="text-red-400 hover:text-red-600 h-6 w-6 p-0"
                              >
                                <Trash size={14} />
                              </Button>
                            </div>
                            
                            <div className="grid grid-cols-3 gap-2 mb-2">
                              <div>
                                <Label className="text-xs">Relation</Label>
                                <Select 
                                  value={member.relation} 
                                  onValueChange={(v) => updateRoomFamilyMember(roomIdx, memberIdx, "relation", v)}
                                >
                                  <SelectTrigger className="earms-input mt-1 text-xs h-8"><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="w/o">Wife (w/o)</SelectItem>
                                    <SelectItem value="s/o">Son (s/o)</SelectItem>
                                    <SelectItem value="d/o">Daughter (d/o)</SelectItem>
                                    <SelectItem value="father">Father</SelectItem>
                                    <SelectItem value="mother">Mother</SelectItem>
                                    <SelectItem value="brother">Brother</SelectItem>
                                    <SelectItem value="sister">Sister</SelectItem>
                                    <SelectItem value="other">Other</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                              <div>
                                <Label className="text-xs">Name</Label>
                                <Input 
                                  value={member.name} 
                                  onChange={(e) => updateRoomFamilyMember(roomIdx, memberIdx, "name", e.target.value)}
                                  onFocus={(e) => e.target.select()} 
                                  className="earms-input mt-1 text-xs h-8" 
                                  placeholder="Full name" 
                                />
                              </div>
                              <div>
                                <Label className="text-xs">Age</Label>
                                <Input 
                                  type="number" 
                                  min="0" 
                                  value={member.age} 
                                  onChange={(e) => updateRoomFamilyMember(roomIdx, memberIdx, "age", e.target.value)}
                                  onFocus={(e) => e.target.select()} 
                                  className="earms-input mt-1 text-xs h-8" 
                                />
                              </div>
                              <div>
                                <Label className="text-xs">Sex</Label>
                                <Select 
                                  value={member.sex} 
                                  onValueChange={(v) => updateRoomFamilyMember(roomIdx, memberIdx, "sex", v)}
                                >
                                  <SelectTrigger className="earms-input mt-1 text-xs h-8"><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="M">M</SelectItem>
                                    <SelectItem value="F">F</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                              <div>
                                <Label className="text-xs">Mobile</Label>
                                <Input 
                                  value={member.mobile} 
                                  onChange={(e) => {
                                    const formatted = formatIndianPhone(e.target.value);
                                    updateRoomFamilyMember(roomIdx, memberIdx, "mobile", formatted);
                                  }}
                                  onFocus={(e) => e.target.select()} 
                                  className="earms-input mt-1 text-xs h-8" 
                                  placeholder="10-digit" 
                                  maxLength={11}
                                />
                              </div>
                            </div>

                            {/* Org Card Checkbox */}
                            <div className="flex items-center gap-2 p-2 bg-white rounded border border-slate-200">
                              <label htmlFor={`org-card-${roomIdx}-${memberIdx}`} className="text-xs font-medium text-slate-700">
                                Org card seen?
                              </label>
                              <select
                                id={`org-card-${roomIdx}-${memberIdx}`}
                                value={member.has_org_card === true ? "yes" : member.has_org_card === false ? "no" : ""}
                                onChange={(e) => updateRoomFamilyMember(roomIdx, memberIdx, "has_org_card", e.target.value === "yes" ? true : e.target.value === "no" ? false : null)}
                                className={`text-xs border rounded px-1 py-0.5 ${member.has_org_card == null && selectedBooking?.is_org ? "border-red-400 bg-red-50" : "border-slate-300"}`}
                                data-testid={`org-card-${roomIdx}-${memberIdx}`}
                              >
                                <option value="">— choose —</option>
                                <option value="yes">Yes, card seen (Org rate)</option>
                                <option value="no">No card (Non-Org rate)</option>
                              </select>
                            </div>
                          </div>
                        ))}

                        {/* Add Family Member Button */}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => addFamilyMemberToRoom(roomIdx)}
                          className="w-full text-xs"
                        >
                          <Plus size={14} className="mr-1" /> Add Family Member to Room {room.room_number}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bank / UPI Details */}
              <div>
                <h4 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                  <Bank size={16} className="text-slate-500" /> Bank / UPI Details (for refund if cancelled)
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Bank Name</Label>
                    <Input value={actionForm.bank_name} onChange={(e) => setActionForm({...actionForm, bank_name: e.target.value})}
                      onFocus={(e) => e.target.select()} placeholder="e.g., State Bank of India" className="earms-input mt-1" data-testid="input-checkin-bank-name" />
                  </div>
                  <div>
                    <Label>IFSC Code</Label>
                    <Input 
                      value={actionForm.bank_ifsc} 
                      onChange={(e) => {
                        const value = toUpperCase(e.target.value);
                        setActionForm({...actionForm, bank_ifsc: value});
                        setCheckinIfscError(value && !validateIFSC(value) ? "Invalid IFSC format (e.g., SBIN0001234)" : "");
                      }}
                      onFocus={(e) => e.target.select()} 
                      placeholder="e.g., SBIN0001234" 
                      className={`earms-input mt-1 ${checkinIfscError ? 'border-red-500' : ''}`}
                      data-testid="input-checkin-bank-ifsc" 
                      maxLength={11}
                    />
                    {checkinIfscError && <p className="text-xs text-red-500 mt-1">{checkinIfscError}</p>}
                  </div>
                  <div>
                    <Label>Account Number</Label>
                    <Input value={actionForm.bank_account} onChange={(e) => setActionForm({...actionForm, bank_account: e.target.value})}
                      onFocus={(e) => e.target.select()} placeholder="Bank account number" className="earms-input mt-1" data-testid="input-checkin-bank-account" />
                  </div>
                  <div>
                    <Label>UPI ID</Label>
                    <Input value={actionForm.upi_id} onChange={(e) => setActionForm({...actionForm, upi_id: e.target.value})}
                      onFocus={(e) => e.target.select()} placeholder="e.g., name@upi" className="earms-input mt-1" data-testid="input-checkin-upi-id" />
                  </div>
                  <div>
                    <Label>UPI Phone</Label>
                    <Input 
                      value={actionForm.upi_phone} 
                      onChange={(e) => {
                        const formatted = formatIndianPhone(e.target.value);
                        setActionForm({...actionForm, upi_phone: formatted});
                        setCheckinUpiPhoneError(formatted && !validateIndianPhone(formatted) ? "Enter a valid 10-digit Indian mobile number" : "");
                      }}
                      onFocus={(e) => e.target.select()} 
                      placeholder="10-digit mobile" 
                      className={`earms-input mt-1 ${checkinUpiPhoneError ? 'border-red-500' : ''}`}
                      data-testid="input-checkin-upi-phone" 
                      maxLength={11}
                    />
                    {checkinUpiPhoneError && <p className="text-xs text-red-500 mt-1">{checkinUpiPhoneError}</p>}
                  </div>
                </div>
              </div>

              {/* Early arrival: check-in moves to today, extra nights billed */}
              {selectedBooking && earlyArrivalDays(selectedBooking) > 0 && (
                <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-sm text-amber-900" data-testid="early-arrival-notice">
                  <p className="font-semibold">Early arrival — {earlyArrivalDays(selectedBooking)} day(s) before the booked date ({format(parseISO(selectedBooking.check_in_date), "dd/MM/yyyy")})</p>
                  <p className="mt-1">
                    Checking in moves this booking's check-in date to today ({format(parseISO(istTodayStr()), "dd/MM/yyyy")}) and the extra
                    night{earlyArrivalDays(selectedBooking) > 1 ? "s are" : " is"} billed in the totals below. The room must be free for
                    {earlyArrivalDays(selectedBooking) > 1 ? " those nights" : " that night"}; if it is not, you will be told which booking is in it.
                  </p>
                </div>
              )}

              {/* Bill Preview at Check-In */}
              {selectedBooking && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                  <h4 className="font-semibold text-slate-700 mb-3 flex items-center gap-2">
                    <CurrencyInr size={16} className="text-blue-500" /> Bill Summary (Updated with Room Assignments)
                  </h4>
                  {(() => {
                    const { nights, roomChargesTotal, extraBedCharge, totalWithExtra, balance, roomChargesBreakdown } = computeCheckInTotals();

                    return (
                      <div className="space-y-1 text-sm">
                        {/* Per-Room Breakdown */}
                        {roomChargesBreakdown.length > 0 && (
                          <div className="mb-2 p-2 bg-white rounded border border-slate-200">
                            <p className="text-xs font-semibold text-slate-700 mb-1">Per-Room Charges ({nights} night{nights > 1 ? "s" : ""}):</p>
                            {roomChargesBreakdown.map((rc, idx) => (
                              <div key={idx} className="flex justify-between text-xs">
                                <span className="text-slate-600">
                                  Room {rc.room_number} ({rc.room_category})
                                  {rc.charge_category === "Non-Org" && <span className="text-red-600 font-bold ml-1">→ Non-Org</span>}
                                  : {fmtINR(rc.rate_per_night, 0)} × {rc.nights}
                                </span>
                                <span className="font-medium">{fmtINR(rc.total, 2)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        
                        <div className="flex justify-between font-semibold">
                          <span className="text-slate-700">Total Room Charges:</span>
                          <span className="font-bold">{fmtINR(roomChargesTotal, 2)}</span>
                        </div>
                        
                        {actionForm.extra_beds > 0 && (
                          <p className="text-xs text-amber-700">
                            {actionForm.extra_beds} extra bed(s) noted — charged at check-out for the days actually used.
                          </p>
                        )}
                        <div className="flex justify-between text-blue-700 border-t border-slate-200 pt-1 mt-1">
                          <span>Advance Already Paid:</span>
                          <span className="font-medium">- {fmtINR((selectedBooking.advance_paid || 0), 2)}</span>
                        </div>
                        <div className="flex justify-between font-bold text-emerald-700 border-t-2 border-emerald-300 pt-1 mt-1">
                          <span>Balance Due at Checkout:</span>
                          <span className="text-base">{fmtINR(balance, 2)}</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Early Checkout Notification (Optional) */}
              <div>
                <Label htmlFor="planned_early_checkout">Planning Early Checkout? (Optional)</Label>
                <p className="text-xs text-slate-500 mb-2">
                  If guest informs you they plan to checkout earlier than booked date, enter it here to charge only actual days stayed.
                </p>
                <Input 
                  id="planned_early_checkout"
                  type="date" 
                  value={actionForm.planned_early_checkout_date || ''}
                  onChange={(e) => setActionForm({...actionForm, planned_early_checkout_date: e.target.value})}
                  className="mt-1"
                  min={selectedBooking?.check_in_date}
                  max={selectedBooking?.check_out_date}
                  placeholder="Leave blank if full stay"
                />
                {actionForm.planned_early_checkout_date && (
                  <p className="text-xs text-blue-600 mt-1">
                    ✓ Guest will be charged from {selectedBooking?.check_in_date} to {actionForm.planned_early_checkout_date}
                  </p>
                )}
              </div>

              {/* Notes */}
              <div>
                <Label>Notes</Label>
                <Textarea value={actionForm.notes} onChange={(e) => setActionForm({...actionForm, notes: e.target.value})}
                  placeholder="Check-in notes..." className="mt-1" data-testid="checkin-notes" />
              </div>

            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowCheckIn(false); setSelectedBooking(null); resetActionForm(); setPhoneError(""); setRoomGuestMapping([]); }}>Cancel</Button>
            <Button onClick={handleCheckIn} className="bg-emerald-500 hover:bg-emerald-600" disabled={!actionForm.staff_id} data-testid="confirm-checkin">
              Confirm Check-In
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== CHECK-OUT DIALOG ===== */}
      <Dialog open={showCheckOut} onOpenChange={setShowCheckOut}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="checkout-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SignOut size={24} className="text-blue-500" />
              Check-Out Guest
            </DialogTitle>
          </DialogHeader>
          {selectedBooking && (
            <div className="space-y-4 py-4">
              <div className="p-4 bg-slate-50 rounded-xl">
                <p className="font-medium">{selectedBooking.guest_name}</p>
                <p className="text-sm text-slate-500">Room {getRoomDisplay(selectedBooking)}</p>
                <p className="text-sm font-medium text-amber-600 mt-2">Balance Due (before check-out charges): {fmtINR(selectedBooking.balance_amount, 0)}</p>
                
                {/* Stay Duration Info */}
                <div className="mt-3 pt-3 border-t border-slate-200">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500">Check-In Date:</span>
                      <p className="font-medium text-slate-700">
                        {selectedBooking.actual_check_in 
                          ? format(new Date(selectedBooking.actual_check_in), "dd MMM yyyy")
                          : selectedBooking.check_in_date}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Check-Out Date:</span>
                      <p className="font-medium text-slate-700">{format(parseISO(checkoutDate), "dd MMM yyyy")}</p>
                    </div>
                    <div>
                      <span className="text-slate-500">Total Duration:</span>
                      <p className="font-semibold text-blue-600">
                        {checkoutStayNights()} night{checkoutStayNights() !== 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Extra Bed Usage During Stay — the ONLY place extra beds are charged */}
              <div className="p-4 bg-blue-50 rounded-xl border border-blue-200">
                <h4 className="font-semibold text-blue-800 mb-1">Extra Bed Usage (If any additional beds used)</h4>
                <p className="text-xs text-blue-700 mb-3">
                  Extra beds are charged here, for the beds and the exact number of days actually used.
                  {selectedBooking.extra_beds > 0 && ` ${selectedBooking.extra_beds} extra bed(s) were noted at check-in — enter what was really used.`}
                </p>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Extra Beds Used</Label>
                    <Input
                      type="number"
                      min="0"
                      max="5"
                      value={actionForm.extra_beds_checkout || 0}
                      onChange={(e) => {
                        const beds = parseInt(e.target.value) || 0;
                        setActionForm({...actionForm, extra_beds_checkout: beds});
                      }}
                      onFocus={(e) => e.target.select()}
                      placeholder="0"
                      className="earms-input mt-1"
                      data-testid="input-extra-beds-checkout"
                    />
                    <p className="text-xs text-slate-500 mt-1">Number of extra beds (0-5)</p>
                  </div>
                  <div>
                    <Label>Days Used</Label>
                    <Input
                      type="number"
                      min="0"
                      max={checkoutStayNights()}
                      value={actionForm.extra_bed_days || 0}
                      onChange={(e) => {
                        const maxDays = checkoutStayNights();
                        const days = parseInt(e.target.value) || 0;
                        if (days > maxDays) {
                          toast.error(`Days used cannot exceed total stay duration of ${maxDays} day${maxDays !== 1 ? 's' : ''}`);
                          return;
                        }
                        setActionForm({...actionForm, extra_bed_days: days});
                      }}
                      onFocus={(e) => e.target.select()}
                      placeholder="0"
                      className="earms-input mt-1"
                      data-testid="input-extra-bed-days"
                    />
                    <p className="text-xs text-slate-500 mt-1">Max: {checkoutStayNights()} days (total stay duration)</p>
                  </div>
                </div>
                {(actionForm.extra_beds_checkout > 0 && actionForm.extra_bed_days > 0) && (
                  <div className="mt-3 p-2 bg-white rounded border border-blue-300">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-slate-600">Extra Bed Charges:</span>
                      <span className="font-semibold text-blue-700">
                        {actionForm.extra_beds_checkout} beds × {actionForm.extra_bed_days} days × ₹75 = {fmtINR(actionForm.extra_beds_checkout * actionForm.extra_bed_days * 75, 0)}
                      </span>
                    </div>
                    {/* Each bed-night counts in the month of that night, so record WHEN the bed was used. */}
                    <div className="mt-2">
                      <Label htmlFor="extra_bed_from" className="text-xs">First night with the extra bed</Label>
                      <Input id="extra_bed_from" type="date" className="earms-input mt-1"
                        value={actionForm.extra_bed_from || ""}
                        min={selectedBooking?.check_in_date}
                        onChange={(e) => setActionForm({ ...actionForm, extra_bed_from: e.target.value })}
                        data-testid="input-extra-bed-from" />
                      <p className="text-xs text-slate-500 mt-1">
                        Leave empty if the bed was used on the last {actionForm.extra_bed_days} night(s) of the stay.
                        {checkoutQuote?.extra_bed_nights?.length > 0 && (
                          <> Bed nights: {checkoutQuote.extra_bed_nights.map((n) => format(parseISO(n.date), "dd/MM/yyyy")).join(", ")}</>
                        )}
                      </p>
                    </div>
                  </div>
                )}
              </div>
              
              {/* Actual Checkout Date (for early checkout tracking) */}
              <div className="p-4 bg-amber-50 rounded-xl border border-amber-200">
                <h4 className="font-semibold text-amber-800 mb-2">Actual Checkout Date</h4>
                <div>
                  <Label htmlFor="actual_checkout_date">Checkout Date</Label>
                  <Input
                    id="actual_checkout_date"
                    type="date"
                    value={checkoutDate}
                    onChange={(e) => setActionForm({...actionForm, actual_checkout_date: e.target.value})}
                    className="mt-1"
                    min={selectedBooking?.check_in_date}
                    max={istTodayStr()}
                  />
                  <p className="text-xs text-slate-500 mt-1">
                    {format(parseISO(checkoutDate), "dd/MM/yyyy")}
                  </p>
                  {selectedBooking?.planned_early_checkout_date && (
                    <div className="mt-2 text-xs p-2 bg-green-50 border border-green-200 rounded">
                      <p className="text-green-700">
                        ✓ Guest informed at check-in about early checkout on {selectedBooking.planned_early_checkout_date}
                      </p>
                      <p className="text-green-600 mt-1">
                        Will be charged for actual days only.
                      </p>
                    </div>
                  )}
                  {checkoutDate > selectedBooking?.check_out_date && (
                    <div className="mt-2 text-xs p-2 bg-amber-100 border border-amber-300 rounded">
                      <p className="text-amber-800">
                        Checking out after the booked date ({selectedBooking.check_out_date}). Billed for the nights actually stayed, up to this date.
                        If the guest really left on the booked date, set the Checkout Date to that day.
                      </p>
                    </div>
                  )}
                  {!selectedBooking?.planned_early_checkout_date && actionForm.actual_checkout_date && actionForm.actual_checkout_date < selectedBooking?.check_out_date && (
                    <div className="mt-2 text-xs p-2 bg-red-50 border border-red-200 rounded">
                      <p className="text-red-700">
                        ⚠️ Guest did NOT inform about early checkout at check-in.
                      </p>
                      <p className="text-red-600 mt-1">
                        Full booking amount will be charged (from {selectedBooking.check_in_date} to {selectedBooking.check_out_date}).
                      </p>
                      {user?.role === "admin" && (
                        <label className="flex items-start gap-2 mt-2 text-red-800 cursor-pointer" data-testid="waive-penalty">
                          <input type="checkbox" className="mt-0.5" checked={!!actionForm.waive_penalty}
                            onChange={(e) => setActionForm({ ...actionForm, waive_penalty: e.target.checked })} />
                          <span>Waive this charge{checkoutQuote?.penalty_amount ? ` (${fmtINR(checkoutQuote.penalty_amount)})` : ""} — bill only the nights actually stayed. Administrator only; this is recorded on the booking.</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              </div>
              
              {/* Detailed Bill Calculation */}
              {(actionForm.extra_beds_checkout > 0 || actionForm.extra_bed_days > 0 || true) && (
                <div className="p-4 bg-green-50 rounded-xl border border-green-300">
                  <h4 className="font-semibold text-green-800 mb-3">Total Bill Calculation</h4>
                  <div className="space-y-2">
                    {!checkoutQuote ? (
                      <p className="text-sm text-slate-600">
                        {checkoutQuoteError
                          ? "⚠️ The bill could not be calculated. Use “Amend Amount” to enter the amount by hand and tell the administrator."
                          : "Calculating bill…"}
                      </p>
                    ) : (() => {
                      const q = checkoutQuote;
                      const amountDue = q.amount_due_now;
                      const numRooms = selectedBooking.num_rooms || (selectedBooking.room_ids || []).length || 1;
                      const reasonNote = {
                        late_checkout: "Billed to the checkout date entered (late check-out).",
                        early_checkout_informed: "Early check-out, informed at check-in — billed for nights actually stayed.",
                        early_checkout_not_informed: "Early check-out, NOT informed at check-in — billed for the full booked stay.",
                      }[q.charge_reason];
                      return (
                        <>
                          <div className="flex justify-between text-sm">
                            <span className="text-slate-600">Room Charges ({q.charged_nights} night{q.charged_nights !== 1 ? 's' : ''} × {numRooms} room{numRooms > 1 ? 's' : ''}):</span>
                            <span className="font-medium">{fmtINR(q.room_total, 0)}</span>
                          </div>
                          {reasonNote && <p className="text-xs text-slate-500">{reasonNote}</p>}
                          {q.extra_bed_charge > 0 && (
                            <div className="flex justify-between text-sm">
                              <span className="text-slate-600">Extra Beds (actual usage):</span>
                              <span className="font-medium">{fmtINR(q.extra_bed_charge, 0)} ({actionForm.extra_beds_checkout} bed{actionForm.extra_beds_checkout > 1 ? 's' : ''} × {actionForm.extra_bed_days} day{actionForm.extra_bed_days > 1 ? 's' : ''})</span>
                            </div>
                          )}
                          {q.advance_paid > 0 && (
                            <div className="flex justify-between text-sm text-orange-600">
                              <span>Less: Advance Paid:</span>
                              <span className="font-medium">-{fmtINR(q.advance_paid, 0)}</span>
                            </div>
                          )}
                          <div className="border-t border-green-300 pt-2 mt-2">
                            <div className="flex justify-between">
                              <span className="font-semibold text-green-900">
                                {amountDue >= 0 ? 'Amount Due at Checkout:' : 'Refund to Customer:'}
                              </span>
                              <span className={`text-xl font-bold ${amountDue >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                                {amountDue >= 0 ? fmtINR(amountDue, 0) : '-' + fmtINR(Math.abs(amountDue), 0)}
                              </span>
                              <input type="hidden" id="calculated-total" value={amountDue.toFixed(2)} />
                            </div>
                            {amountDue < 0 && (
                              <p className="text-xs text-red-600 mt-2">⚠️ Customer has overpaid. Please process refund of {fmtINR(Math.abs(amountDue), 0)}</p>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                  
                  {/* Amend and Confirm Buttons */}
                  <div className="flex gap-2 mt-4">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        // Focus on final payment input to allow manual editing
                        const finalPaymentInput = document.querySelector('input[data-testid="input-final-payment"]');
                        if (finalPaymentInput) {
                          finalPaymentInput.focus();
                          finalPaymentInput.select();
                          toast.info("You can now manually edit the payment amount");
                        }
                      }}
                      className="flex items-center gap-1"
                    >
                      <Pencil size={14} />
                      Amend Amount
                    </Button>
                    <Button
                      size="sm"
                      disabled={!checkoutQuote}
                      onClick={() => {
                        const totalInput = document.getElementById('calculated-total');
                        const totalDue = totalInput ? parseFloat(totalInput.value) : 0;
                        
                        // If total is 0 or negative (refund), set payment mode to Cash automatically to enable proceed button
                        if (totalDue <= 0) {
                          setActionForm({...actionForm, final_payment: totalDue, payment_mode: 'Cash'});
                          if (totalDue === 0) {
                            toast.success(`Amount confirmed: ₹0 - No payment required`);
                          } else {
                            toast.success(`Amount confirmed: Refund of ${fmtINR(Math.abs(totalDue), 0)} due to guest`);
                          }
                        } else {
                          setActionForm({...actionForm, final_payment: totalDue});
                          toast.success(`Amount confirmed: ${fmtINR(totalDue, 0)}`);
                        }
                      }}
                      className="flex items-center gap-1 bg-green-600 hover:bg-green-700"
                    >
                      <CheckCircle size={14} />
                      Confirm Amount
                    </Button>
                  </div>
                </div>
              )}
              
              <div>
                <Label>Staff Member *</Label>
                <Select value={actionForm.staff_id} onValueChange={(v) => setActionForm({...actionForm, staff_id: v})}>
                  <SelectTrigger className="earms-input mt-1" data-testid="select-staff-checkout">
                    <SelectValue placeholder="Select staff" />
                  </SelectTrigger>
                  <SelectContent>
                    {staff.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name} ({s.staff_type})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Final Payment *</Label>
                  <Input
                    type="number"
                    value={actionForm.final_payment || 0}
                    onChange={(e) => setActionForm({...actionForm, final_payment: parseFloat(e.target.value) || 0})}
                    onFocus={(e) => e.target.select()}
                    className="earms-input mt-1"
                    data-testid="input-final-payment"
                  />
                  <p className="text-xs text-slate-500 mt-1">
                    Click "Confirm Amount" to auto-fill calculated total, or "Amend Amount" to edit manually
                  </p>
                  {actionForm.final_payment === 0 && (
                    <p className="text-xs text-green-600 font-medium mt-1">
                      ✓ No payment required - "Proceed to Feedback" enabled
                    </p>
                  )}
                  {actionForm.final_payment < 0 && (
                    <p className="text-xs text-blue-600 font-medium mt-1">
                      ℹ️ Refund of {fmtINR(Math.abs(actionForm.final_payment), 0)} due to guest - "Proceed to Feedback" enabled
                    </p>
                  )}
                </div>
                <div>
                  <Label>Payment Mode {actionForm.final_payment === 0 ? '' : '*'}</Label>
                  <Select 
                    value={actionForm.payment_mode} 
                    onValueChange={(v) => setActionForm({...actionForm, payment_mode: v, payment_id: ""})}
                    disabled={actionForm.final_payment === 0}
                  >
                    <SelectTrigger className="earms-input mt-1" data-testid="select-payment-mode-checkout">
                      <SelectValue placeholder="Mode" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">Cash</SelectItem>
                      <SelectItem value="upi">UPI</SelectItem>
                      <SelectItem value="card">Card</SelectItem>
                      <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    </SelectContent>
                  </Select>
                  {actionForm.final_payment === 0 && (
                    <p className="text-xs text-slate-500 mt-1">Auto-set to Cash for zero payment</p>
                  )}
                </div>
              </div>

              {/* Payment Details Fields Based on Mode */}
              {actionForm.payment_mode === "cash" && (
                <div>
                  <Label>Cash Receipt Number *</Label>
                  <Input 
                    value={actionForm.payment_id || ""} 
                    onChange={(e) => setActionForm({...actionForm, payment_id: e.target.value})}
                    onFocus={(e) => e.target.select()} 
                    placeholder="Receipt / Voucher number" 
                    className="earms-input mt-1" 
                    data-testid="input-cash-receipt-checkout" 
                  />
                </div>
              )}

              {actionForm.payment_mode === "card" && (
                <div className="space-y-3">
                  <div>
                    <Label>Card Transaction Reference *</Label>
                    <Input 
                      value={actionForm.payment_id || ""} 
                      onChange={(e) => setActionForm({...actionForm, payment_id: e.target.value})}
                      onFocus={(e) => e.target.select()} 
                      placeholder="Card approval / transaction ID" 
                      className="earms-input mt-1" 
                      data-testid="input-card-transaction-checkout" 
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Last 4 Digits of Card</Label>
                      <Input 
                        value={actionForm.card_last4 || ""} 
                        onChange={(e) => setActionForm({...actionForm, card_last4: e.target.value.slice(0, 4)})}
                        onFocus={(e) => e.target.select()} 
                        placeholder="XXXX" 
                        className="earms-input mt-1" 
                        maxLength={4}
                        data-testid="input-card-last4-checkout" 
                      />
                    </div>
                    <div>
                      <Label>Card Type</Label>
                      <Select 
                        value={actionForm.card_type || ""} 
                        onValueChange={(v) => setActionForm({...actionForm, card_type: v})}
                      >
                        <SelectTrigger className="earms-input mt-1">
                          <SelectValue placeholder="Select" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="visa">Visa</SelectItem>
                          <SelectItem value="mastercard">Mastercard</SelectItem>
                          <SelectItem value="rupay">RuPay</SelectItem>
                          <SelectItem value="amex">Amex</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              )}

              {actionForm.payment_mode === "upi" && (
                <div className="space-y-3">
                  <div>
                    <Label>UPI Transaction ID *</Label>
                    <Input 
                      value={actionForm.payment_id || ""} 
                      onChange={(e) => setActionForm({...actionForm, payment_id: e.target.value})}
                      onFocus={(e) => e.target.select()} 
                      placeholder="UPI Transaction/Reference ID" 
                      className="earms-input mt-1" 
                      data-testid="input-upi-transaction-checkout" 
                    />
                    <p className="text-xs text-amber-600 mt-1">⚠️ Transaction ID is unique for each payment</p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>UPI ID (Optional)</Label>
                      <Input 
                        value={actionForm.upi_id || (selectedBooking.upi_id || "")} 
                        onChange={(e) => setActionForm({...actionForm, upi_id: e.target.value})}
                        onFocus={(e) => e.target.select()} 
                        placeholder="example@upi" 
                        className="earms-input mt-1 bg-slate-50" 
                        data-testid="input-upi-id-checkout" 
                      />
                      {selectedBooking.upi_id && (
                        <p className="text-xs text-green-600 mt-1">✓ Auto-filled from booking</p>
                      )}
                    </div>
                    <div>
                      <Label>UPI Phone (Optional)</Label>
                      <Input 
                        value={actionForm.upi_phone || (selectedBooking.upi_phone || "")} 
                        onChange={(e) => setActionForm({...actionForm, upi_phone: formatIndianPhone(e.target.value)})}
                        onFocus={(e) => e.target.select()} 
                        placeholder="10-digit mobile" 
                        className="earms-input mt-1 bg-slate-50" 
                        maxLength={11}
                        data-testid="input-upi-phone-checkout" 
                      />
                      {selectedBooking.upi_phone && (
                        <p className="text-xs text-green-600 mt-1">✓ Auto-filled from booking</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {actionForm.payment_mode === "bank_transfer" && (
                <div className="space-y-3">
                  <div>
                    <Label>Bank Transfer Reference *</Label>
                    <Input 
                      value={actionForm.payment_id || ""} 
                      onChange={(e) => setActionForm({...actionForm, payment_id: e.target.value})}
                      onFocus={(e) => e.target.select()} 
                      placeholder="NEFT/IMPS/RTGS reference" 
                      className="earms-input mt-1" 
                      data-testid="input-bank-transfer-checkout" 
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Bank Name</Label>
                      <Input 
                        value={actionForm.bank_name || (selectedBooking.bank_name || "")} 
                        onChange={(e) => setActionForm({...actionForm, bank_name: e.target.value})}
                        onFocus={(e) => e.target.select()} 
                        placeholder="Bank name" 
                        className="earms-input mt-1 bg-slate-50" 
                        data-testid="input-bank-name-checkout" 
                      />
                      {selectedBooking.bank_name && (
                        <p className="text-xs text-green-600 mt-1">✓ Auto-filled from booking</p>
                      )}
                    </div>
                    <div>
                      <Label>IFSC Code</Label>
                      <Input 
                        value={actionForm.bank_ifsc || (selectedBooking.bank_ifsc || "")} 
                        onChange={(e) => setActionForm({...actionForm, bank_ifsc: toUpperCase(e.target.value)})}
                        onFocus={(e) => e.target.select()} 
                        placeholder="e.g., SBIN0001234" 
                        className="earms-input mt-1 bg-slate-50" 
                        maxLength={11}
                        data-testid="input-bank-ifsc-checkout" 
                      />
                      {selectedBooking.bank_ifsc && (
                        <p className="text-xs text-green-600 mt-1">✓ Auto-filled from booking</p>
                      )}
                    </div>
                  </div>
                  <div>
                    <Label>Account Number</Label>
                    <Input 
                      value={actionForm.bank_account || (selectedBooking.bank_account || "")} 
                      onChange={(e) => setActionForm({...actionForm, bank_account: e.target.value})}
                      onFocus={(e) => e.target.select()} 
                      placeholder="Account number" 
                      className="earms-input mt-1 bg-slate-50" 
                      data-testid="input-bank-account-checkout" 
                    />
                    {selectedBooking.bank_account && (
                      <p className="text-xs text-green-600 mt-1">✓ Auto-filled from booking</p>
                    )}
                  </div>
                </div>
              )}
              <div>
                <Label>Notes</Label>
                <Textarea
                  value={actionForm.notes}
                  onChange={(e) => setActionForm({...actionForm, notes: e.target.value})}
                  placeholder="Check-out notes..."
                  className="mt-1"
                  data-testid="checkout-notes"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCheckOut(false)}>Cancel</Button>
            <Button 
              onClick={handleProceedToFeedback} 
              className="bg-blue-500 hover:bg-blue-600" 
              data-testid="confirm-checkout"
              disabled={(() => {
                // If final payment is 0 or negative (refund), auto-enable after payment mode is set
                if (actionForm.final_payment <= 0) {
                  return !actionForm.payment_mode;
                }
                
                // Basic validation for positive payments
                if (!actionForm.payment_mode || !actionForm.final_payment) {
                  return true;
                }
                
                // Mode-specific validation for positive payments
                if (actionForm.payment_mode === "UPI") {
                  // Require transaction ID for UPI
                  return !actionForm.payment_id || actionForm.payment_id.trim() === "";
                }
                
                if (actionForm.payment_mode === "Card") {
                  // Require transaction ID for Card
                  return !actionForm.payment_id || actionForm.payment_id.trim() === "";
                }
                
                if (actionForm.payment_mode === "Bank Transfer") {
                  // Require transaction ID for Bank Transfer
                  return !actionForm.payment_id || actionForm.payment_id.trim() === "";
                }
                
                // Cash mode doesn't require transaction ID
                return false;
              })()}
            >
              Proceed to Feedback
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== CANCEL BOOKING DIALOG ===== */}
      <Dialog open={showCancel} onOpenChange={(open) => { setShowCancel(open); if (!open) { setSelectedBooking(null); setRefundInfo(null); } }}>
        <DialogContent data-testid="cancel-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <X size={24} />
              Cancel Booking
            </DialogTitle>
          </DialogHeader>
          {selectedBooking && (
            <div className="space-y-4 py-4">
              <div className="p-4 bg-red-50 rounded-xl">
                <p className="font-medium text-red-800">{selectedBooking.guest_name}</p>
                <p className="text-sm text-red-600">Booking #{selectedBooking.booking_number}</p>
                <p className="text-sm text-red-600">Advance Paid: {fmtINR(selectedBooking.advance_paid, 0)}</p>
              </div>

              {/* Refund Calculation */}
              {refundInfo ? (
                <div className="p-4 bg-amber-50 rounded-xl border border-amber-200">
                  <h4 className="font-semibold text-amber-800 mb-2">Refund Calculation</h4>
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Days until check-in:</span>
                      <span className="font-medium">{Math.round(refundInfo.hours_until_checkin / 24)} days</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Advance Paid:</span>
                      <span>{fmtINR(refundInfo.advance_paid, 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Cancellation Charge ({refundInfo.charge_percent}%):</span>
                      <span className="text-red-600">- {fmtINR(refundInfo.cancellation_charge, 0)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-amber-200 mt-2">
                      <span className="font-semibold text-amber-800">Refund Amount:</span>
                      <span className="font-bold text-lg text-emerald-700">{fmtINR(refundInfo.refund_amount, 0)}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-2 p-3 bg-slate-50 rounded-xl text-slate-500">
                  <SpinnerGap size={18} className="animate-spin" />
                  Calculating refund...
                </div>
              )}

              <div>
                <Label>Cancellation Reason</Label>
                <Textarea
                  value={actionForm.reason}
                  onChange={(e) => setActionForm({...actionForm, reason: e.target.value})}
                  placeholder="Reason for cancellation..."
                  className="mt-1"
                  data-testid="cancel-reason"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCancel(false)}>Go Back</Button>
            <Button
              onClick={handleCancel}
              variant="destructive"
              data-testid="confirm-cancel"
              disabled={!refundInfo || !actionForm.reason || actionForm.reason.trim() === ""}
            >
              Confirm Cancellation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== PENDING REFUNDS DIALOG ===== */}
      <Dialog open={showPendingRefunds} onOpenChange={setShowPendingRefunds}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="pending-refunds-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-700">
              <ArrowCounterClockwise size={24} />
              Pending Refunds
            </DialogTitle>
          </DialogHeader>
          <div className="py-4">
            {pendingRefunds.length === 0 ? (
              <div className="text-center py-8 text-slate-500">
                <ArrowCounterClockwise size={40} className="mx-auto mb-3 text-slate-300" />
                <p>No pending refunds</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <p className="text-sm text-amber-700 font-medium">{pendingRefunds.length} refund(s) pending</p>
                  <Button size="sm" onClick={() => {
                    const result = generateRefundsPDF(pendingRefunds);
                    showPDFNotification(result, `Refunds Report (${result.count} refunds)`);
                  }} className="flex items-center gap-1 bg-red-600 hover:bg-red-700 text-white" data-testid="print-refunds-btn">
                    <FilePdf size={16} /> Print PDF
                  </Button>
                </div>
                {pendingRefunds.map((refund) => (
                  <div key={refund.id} className="p-4 border border-amber-200 bg-amber-50 rounded-xl" data-testid={`refund-item-${refund.id}`}>
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <p className="font-semibold text-slate-800">{refund.guest_name}</p>
                        <p className="text-sm text-slate-500">Booking #{refund.booking_number}</p>
                        <p className="text-lg font-bold text-amber-700 mt-1">{fmtINR(refund.amount, 0)}</p>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => handleProcessRefund(refund)}
                        className="bg-emerald-500 hover:bg-emerald-600 text-white"
                        disabled={isViewer}
                        title={isViewer ? "Viewers cannot process refunds" : undefined}
                        data-testid={`process-refund-btn-${refund.id}`}
                      >
                        Mark Refunded
                      </Button>
                    </div>
                    {/* Bank / UPI details */}
                    <div className="mt-2 p-3 bg-white rounded-lg border border-amber-100 text-sm">
                      <p className="font-medium text-slate-700 mb-1">Refund Details:</p>
                      {refund.bank_name && <p className="text-slate-600"><span className="font-medium">Bank:</span> {refund.bank_name}</p>}
                      {refund.bank_account && <p className="text-slate-600"><span className="font-medium">Account:</span> {refund.bank_account}</p>}
                      {refund.bank_ifsc && <p className="text-slate-600"><span className="font-medium">IFSC:</span> {refund.bank_ifsc}</p>}
                      {refund.upi_id && <p className="text-slate-600"><span className="font-medium">UPI ID:</span> {refund.upi_id}</p>}
                      {refund.upi_phone && <p className="text-slate-600"><span className="font-medium">UPI Phone:</span> {refund.upi_phone}</p>}
                      {refund.upi_number && !refund.upi_id && !refund.upi_phone && <p className="text-slate-600"><span className="font-medium">UPI:</span> {refund.upi_number}</p>}
                      {!refund.bank_name && !refund.bank_account && !refund.upi_id && !refund.upi_phone && !refund.upi_number && (
                        <p className="text-slate-400 italic">No bank/UPI details on record</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPendingRefunds(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== PROCESS REFUND DIALOG ===== */}
      <Dialog open={!!refundAction} onOpenChange={(open) => { if (!open) setRefundAction(null); }}>
        <DialogContent data-testid="process-refund-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-700">
              <ArrowCounterClockwise size={24} />
              Mark Refund as Completed
            </DialogTitle>
          </DialogHeader>
          {refundAction && (
            <div className="space-y-4 py-4">
              <div className="p-4 bg-emerald-50 rounded-xl">
                <p className="font-medium">{refundAction.guest_name}</p>
                <p className="text-sm text-slate-500">Booking #{refundAction.booking_number}</p>
                <p className="text-lg font-bold text-emerald-700">Refund Amount: {fmtINR(refundAction.amount, 0)}</p>
              </div>
              <div>
                <Label>Transaction Reference *</Label>
                <Input
                  value={refundForm.transaction_ref}
                  onChange={(e) => setRefundForm({...refundForm, transaction_ref: e.target.value})}
                  onFocus={(e) => e.target.select()}
                  placeholder="UTR / Transaction ID / Reference number"
                  className="earms-input mt-1"
                  data-testid="input-transaction-ref"
                />
              </div>
              <div>
                <Label>Refund Date</Label>
                <Input
                  type="date"
                  value={refundForm.refund_date}
                  onChange={(e) => setRefundForm({...refundForm, refund_date: e.target.value})}
                  className="earms-input mt-1"
                  data-testid="input-refund-date"
                />
              </div>
              <div>
                <Label>Notes</Label>
                <Textarea
                  value={refundForm.notes}
                  onChange={(e) => setRefundForm({...refundForm, notes: e.target.value})}
                  placeholder="Additional notes..."
                  className="mt-1"
                  data-testid="refund-notes"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundAction(null)}>Cancel</Button>
            <Button onClick={handleConfirmRefund} className="bg-emerald-500 hover:bg-emerald-600" data-testid="confirm-refund">
              Confirm Refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== FEEDBACK FORM (before completing checkout) ===== */}
      {showFeedback && pendingCheckoutBooking && (
        <FeedbackForm
          booking={pendingCheckoutBooking}
          open={showFeedback}
          onClose={() => { setShowFeedback(false); setPendingCheckoutBooking(null); }}
          onSubmitted={handleFeedbackSubmitted}
        />
      )}


      {/* ===== GUEST HISTORY DIALOG ===== */}
      <Dialog open={showGuestHistory} onOpenChange={(open) => { setShowGuestHistory(open); if (!open) resetGuestHistorySearch(); }}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto" data-testid="guest-history-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MagnifyingGlass size={24} className="text-indigo-500" weight="fill" />
              Guest History Lookup
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-6">
            {/* Search Form */}
            <div className="space-y-4">
              <p className="text-sm text-slate-600">Search by any of the following (at least one required)</p>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Phone Number</Label>
                  <Input
                    value={guestHistorySearch.phone}
                    onChange={(e) => setGuestHistorySearch(prev => ({ ...prev, phone: formatIndianPhone(e.target.value) }))}
                    onFocus={(e) => e.target.select()}
                    placeholder="10-digit mobile number"
                    className="earms-input mt-1"
                    data-testid="history-phone-input"
                    maxLength={11}
                  />
                </div>
                <div>
                  <Label>Aadhaar Number</Label>
                  <Input
                    value={guestHistorySearch.aadhaar}
                    onChange={(e) => setGuestHistorySearch(prev => ({ ...prev, aadhaar: e.target.value.replace(/\D/g, '').slice(0, 12) }))}
                    onFocus={(e) => e.target.select()}
                    placeholder="12-digit Aadhaar number"
                    className="earms-input mt-1"
                    data-testid="history-aadhaar-input"
                    maxLength={12}
                  />
                </div>
                <div className="col-span-2">
                  <Label>Guest Name</Label>
                  <Input
                    value={guestHistorySearch.name}
                    onChange={(e) => setGuestHistorySearch(prev => ({ ...prev, name: e.target.value }))}
                    onFocus={(e) => e.target.select()}
                    placeholder="Full or partial name"
                    className="earms-input mt-1"
                    data-testid="history-name-input"
                  />
                </div>
              </div>

              <div className="flex gap-3">
                <Button
                  onClick={handleSearchGuestHistory}
                  disabled={loadingHistory}
                  className="flex items-center gap-2 bg-indigo-500 hover:bg-indigo-600"
                  data-testid="search-history-btn"
                >
                  {loadingHistory ? (
                    <><SpinnerGap size={20} className="animate-spin" /> Searching...</>
                  ) : (
                    <><MagnifyingGlass size={20} /> Search</>
                  )}
                </Button>
                <Button
                  variant="outline"
                  onClick={resetGuestHistorySearch}
                  className="flex items-center gap-2"
                >
                  Clear
                </Button>
              </div>
            </div>

            {/* Results */}
            {guestHistoryData && guestHistoryData.found && (
              <div className="space-y-6 mt-6 border-t pt-6">
                {/* Guest Info Summary */}
                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
                  <h3 className="font-semibold text-indigo-900 mb-3 flex items-center gap-2">
                    <User size={20} />
                    Guest Information
                  </h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                    <div>
                      <p className="text-slate-500">Name</p>
                      <p className="font-medium text-slate-800">{guestHistoryData.guest_info.guest_name}</p>
                    </div>
                    {guestHistoryData.guest_info.guest_contact && (
                      <div>
                        <p className="text-slate-500">Phone</p>
                        <p className="font-medium text-slate-800">{guestHistoryData.guest_info.guest_contact}</p>
                      </div>
                    )}
                    {guestHistoryData.guest_info.is_org !== undefined && (
                      <div>
                        <p className="text-slate-500">Classification</p>
                        <p className="font-medium text-slate-800">{guestHistoryData.guest_info.is_org ? "Organization" : "Non-Organization"}</p>
                      </div>
                    )}
                    {guestHistoryData.guest_info.org_color && (
                      <div>
                        <p className="text-slate-500">Color</p>
                        <p className="font-medium text-slate-800">{guestHistoryData.guest_info.org_color}</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Statistics */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-center">
                    <div className="text-2xl font-bold text-blue-800">{guestHistoryData.statistics.total_bookings}</div>
                    <div className="text-xs text-blue-600 mt-1">Total Bookings</div>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-center">
                    <div className="text-2xl font-bold text-emerald-800">{guestHistoryData.statistics.completed_stays}</div>
                    <div className="text-xs text-emerald-600 mt-1">Completed Stays</div>
                  </div>
                  <div className="bg-purple-50 border border-purple-200 rounded-xl p-4 text-center">
                    <div className="text-2xl font-bold text-purple-800">{guestHistoryData.statistics.total_nights_stayed}</div>
                    <div className="text-xs text-purple-600 mt-1">Total Nights</div>
                  </div>
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-center">
                    <div className="text-2xl font-bold text-amber-800">{fmtINR(guestHistoryData.statistics.total_spent, 0)}</div>
                    <div className="text-xs text-amber-600 mt-1">Total Spent</div>
                  </div>
                </div>

                {/* Money record: paid, refunded, refunds still pending */}
                <div className="grid grid-cols-3 gap-3 text-center text-sm" data-testid="guest-money-record">
                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="font-bold text-slate-800">{fmtINR(guestHistoryData.statistics.total_paid || 0, 0)}</div>
                    <div className="text-xs text-slate-500">Paid by the guest</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="font-bold text-slate-800">{fmtINR(guestHistoryData.statistics.total_refunded || 0, 0)}</div>
                    <div className="text-xs text-slate-500">Refunded to the guest</div>
                  </div>
                  <div className={`rounded-xl border p-3 ${guestHistoryData.statistics.refunds_pending ? "border-red-300 bg-red-50" : "border-slate-200"}`}>
                    <div className="font-bold text-slate-800">{fmtINR(guestHistoryData.statistics.refunds_pending || 0, 0)}</div>
                    <div className="text-xs text-slate-500">Refund not yet paid</div>
                  </div>
                </div>

                {/* Booking History */}
                <div>
                  <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
                    <CalendarCheck size={20} />
                    Booking History ({guestHistoryData.bookings.length})
                  </h3>
                  <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2">
                    {guestHistoryData.bookings.map((booking) => (
                      <div 
                        key={booking.id} 
                        className="border border-slate-200 rounded-xl p-4 hover:border-indigo-300 transition-colors"
                      >
                        <div className="flex items-start justify-between mb-3">
                          <div>
                            <p className="font-semibold text-slate-800">#{booking.booking_number}</p>
                            <p className="text-xs text-slate-500">
                              {format(parseISO(booking.check_in_date), "dd MMM yyyy")} - {format(parseISO(booking.check_out_date), "dd MMM yyyy")}
                            </p>
                          </div>
                          <Badge className={
                            booking.status === "checked_out" ? "badge-success" :
                            booking.status === "checked_in" ? "badge-warning" :
                            booking.status === "confirmed" ? "badge-info" :
                            "badge-danger"
                          }>
                            {booking.status === "checked_in" ? "Checked In" :
                             booking.status === "checked_out" ? "Checked Out" :
                             booking.status === "confirmed" ? "Confirmed" :
                             "Cancelled"}
                          </Badge>
                        </div>
                        
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                          <div>
                            <p className="text-slate-500 text-xs">Room(s)</p>
                            <p className="font-medium text-slate-700">{booking.room_numbers.join(", ")}</p>
                          </div>
                          <div>
                            <p className="text-slate-500 text-xs">Category</p>
                            <p className="font-medium text-slate-700">{[...new Set(booking.room_categories)].join(", ")}</p>
                          </div>
                          <div>
                            <p className="text-slate-500 text-xs">Total Amount</p>
                            <p className="font-medium text-slate-700">{fmtINR(booking.total_amount, 0)}</p>
                          </div>
                          <div>
                            <p className="text-slate-500 text-xs">Payment</p>
                            <p className="font-medium text-slate-700">{booking.payment_mode || "N/A"}</p>
                          </div>
                        </div>

                        {booking.extra_beds > 0 && (
                          <p className="text-xs text-slate-500 mt-2">Extra Beds: {booking.extra_beds}</p>
                        )}
                        <p className="text-xs text-slate-600 mt-2">
                          Paid: advance {fmtINR(booking.advance_paid || 0, 0)}
                          {booking.final_payment > 0 ? ` + ${fmtINR(booking.final_payment, 0)} at check-out` : ""}
                          {booking.handed_back > 0 ? ` · handed back ${fmtINR(booking.handed_back, 0)} at check-out` : ""}
                        </p>
                        {(booking.refunds || []).map((r, i) => (
                          <p key={i} className={`text-xs mt-1 ${r.status === "completed" ? "text-emerald-700" : "text-red-700"}`}>
                            Refund {fmtINR(r.amount, 0)}: {r.status === "completed"
                              ? `paid${r.paid_on ? ` on ${String(r.paid_on).slice(0, 10).split("-").reverse().join("/")}` : ""}${r.reference ? ` (ref ${r.reference})` : ""}`
                              : "not yet paid"}
                          </p>
                        ))}
                        {booking.status === "cancelled" && booking.advance_paid > 0 && !(booking.refunds || []).length && (
                          <p className="text-xs mt-1 text-slate-500">No refund recorded for this cancellation (advance kept).</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {guestHistoryData && !guestHistoryData.found && (
              <div className="text-center py-8 text-slate-500">
                <MagnifyingGlass size={48} className="mx-auto mb-3 opacity-30" />
                <p>No booking history found for this guest</p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button onClick={() => { setShowGuestHistory(false); resetGuestHistorySearch(); }}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== 4-NIGHT CONFIRMATION DIALOG ===== */}
      <Dialog open={showNightConfirmation} onOpenChange={setShowNightConfirmation}>
        <DialogContent className="max-w-md" data-testid="night-confirmation-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <WarningCircle size={24} weight="fill" />
              Extended Stay Confirmation
            </DialogTitle>
          </DialogHeader>
          
          <div className="py-4">
            <p className="text-slate-700 mb-4">
              You are booking room(s) for more than 4 nights.
            </p>
            <p className="text-slate-700 font-semibold">
              Please confirm that you have taken due approval from OIC ECSAG for the same.
            </p>
          </div>

          <DialogFooter className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setShowNightConfirmation(false);
                setPendingBookingData(null);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={executeBooking}
              className="bg-amber-500 hover:bg-amber-600"
            >
              Confirm & Proceed
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== RATE CHANGED SINCE BOOKING (shown at check-in) ===== */}
      <Dialog open={!!rateChangeConfirm} onOpenChange={(open) => { if (!open) setRateChangeConfirm(null); }}>
        <DialogContent className="max-w-md" data-testid="rate-change-confirm-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <WarningCircle size={24} weight="fill" />
              {earlyArrivalDays(selectedBooking) > 0 ? "Early Arrival — New Total" : "Rate Changed Since Booking"}
            </DialogTitle>
          </DialogHeader>

          <div className="py-4 space-y-3">
            <p className="text-slate-700">
              {earlyArrivalDays(selectedBooking) > 0
                ? `The guest is arriving ${earlyArrivalDays(selectedBooking)} day(s) before the booked date. Check-in moves to today and the extra night(s) are billed.`
                : "The room rate has changed since this booking was made (a rate revision took effect for this check-in date). The bill will be recalculated at check-in."}
            </p>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Originally quoted:</span>
                <span className="font-medium">{fmtINR(rateChangeConfirm?.oldTotal || 0, 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">New total:</span>
                <span className="font-bold text-amber-700">{fmtINR(rateChangeConfirm?.newTotal || 0, 0)}</span>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Confirm to check in at the new total, or cancel to review the booking first.
            </p>
          </div>

          <DialogFooter className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => setRateChangeConfirm(null)}
              data-testid="rate-change-cancel-btn"
            >
              Cancel
            </Button>
            <Button
              onClick={() => submitCheckIn(rateChangeConfirm.cleanPhone, rateChangeConfirm.allFamilyMembers)}
              className="bg-amber-500 hover:bg-amber-600"
              data-testid="rate-change-confirm-btn"
            >
              Confirm Check-In
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* ===== WHATSAPP MESSAGE MODAL ===== */}
      <Dialog open={showWhatsAppModal} onOpenChange={setShowWhatsAppModal}>
        <DialogContent className="max-w-lg" data-testid="whatsapp-modal">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-600">
              <CheckSquare size={24} weight="fill" />
              Booking Confirmed!
            </DialogTitle>
          </DialogHeader>
          
          {createdBookingData && (
            <div className="space-y-4 py-4">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                <p className="text-sm text-emerald-700 mb-2">✅ Booking created successfully!</p>
                <p className="font-semibold text-emerald-800">Booking #{createdBookingData.booking_number}</p>
                <p className="text-sm text-emerald-700">{createdBookingData.guest_name}</p>
                <p className="text-sm text-emerald-600">
                  Room {(createdBookingData.room_numbers || []).join(", ")} · {(createdBookingData.room_categories || []).filter((v, i, arr) => arr.indexOf(v) === i).join(", ")}
                </p>
              </div>

              <div>
                <Label className="font-semibold text-slate-700 mb-2 block">
                  WhatsApp Message (Ready to Copy)
                </Label>
                <div className="relative">
                  <Textarea
                    readOnly
                    value={`🏠 *ARAAMGAH BOOKING CONFIRMATION*

Dear ${createdBookingData.guest_name},

Your booking has been confirmed! 🎉

📋 *Booking Details:*
• Booking No: ${createdBookingData.booking_number}
• Guest: ${createdBookingData.guest_name}
${createdBookingData.is_org !== undefined ? `• Type: ${createdBookingData.is_org ? "Organization" : "Non-Organization"}\n` : ""}${createdBookingData.org_color ? `• Color: ${createdBookingData.org_color}\n` : ""}• Room(s): ${(createdBookingData.room_numbers || []).join(", ")}
• Category: ${(createdBookingData.room_categories || []).filter((v, i, arr) => arr.indexOf(v) === i).join(", ")}

📅 *Stay Period:*
• Check-in: ${format(parseISO(createdBookingData.check_in_date), "dd MMM yyyy")} - 1300h
• Check-out: ${format(parseISO(createdBookingData.check_out_date), "dd MMM yyyy")} - 0800h

💰 *Payment:*
• Total Amount: ${fmtINR(createdBookingData.total_amount, 0)}
• Advance Paid: ${fmtINR(createdBookingData.advance_paid, 0)}
• Balance Due: ${fmtINR(createdBookingData.balance_amount, 0)}

*Guidelines for guests pl*
1. Pl carry aadhar card as ID proof for smooth check in. *Non-Org guests and unaccompanied guests* are not allowed without organization member. Org Card & Aadhar card required for verification.
2. Max 4 days res at a time.
3. Extra bed charges is Rs 75/- per day.
4. Cancellation- 100% Adv booking will be refunded only if indl info the JCO I/C ECSAG regarding cancellation 04 days before the date of booking. 50% booking amt will be refunded if informed within 2-4 days of booking. No refund will be given if informed within 2 days of booking date.
5. Only alloted rooms will be opened by the incharge.
6. Pets are not allowed.

Have A comfortable stay,
Regards
ECSAG Shillong`}
                    className="mt-2 font-mono text-sm min-h-[400px] bg-slate-50"
                    onClick={(e) => e.target.select()}
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="absolute top-2 right-2 bg-white"
                    onClick={() => {
                      const message = `🏠 *ARAAMGAH BOOKING CONFIRMATION*

Dear ${createdBookingData.guest_name},

Your booking has been confirmed! 🎉

📋 *Booking Details:*
• Booking No: ${createdBookingData.booking_number}
• Guest: ${createdBookingData.guest_name}
• Room(s): ${(createdBookingData.room_numbers || []).join(", ")}
• Category: ${(createdBookingData.room_categories || []).filter((v, i, arr) => arr.indexOf(v) === i).join(", ")}

📅 *Stay Period:*
• Check-in: ${format(parseISO(createdBookingData.check_in_date), "dd MMM yyyy")} - 1300h
• Check-out: ${format(parseISO(createdBookingData.check_out_date), "dd MMM yyyy")} - 0800h

💰 *Payment:*
• Total Amount: ${fmtINR(createdBookingData.total_amount, 0)}
• Advance Paid: ${fmtINR(createdBookingData.advance_paid, 0)}
• Balance Due: ${fmtINR(createdBookingData.balance_amount, 0)}

*Guidelines for guests pl*
1. Pl carry aadhar card as ID proof for smooth check in. *Non-Org guests and unaccompanied guests* are not allowed without organization member. Org Card & Aadhar card required for verification.
2. Max 4 days res at a time.
3. Extra bed charges is Rs 75/- per day.
4. Cancellation- 100% Adv booking will be refunded only if indl info the JCO I/C ECSAG regarding cancellation 04 days before the date of booking. 50% booking amt will be refunded if informed within 2-4 days of booking. No refund will be given if informed within 2 days of booking date.
5. Only alloted rooms will be opened by the incharge.
6. Pets are not allowed.

Have A comfortable stay,
Regards
ECSAG Shillong`;
                      navigator.clipboard.writeText(message);
                      toast.success("Message copied to clipboard!");
                    }}
                    data-testid="copy-whatsapp-btn"
                  >
                    Copy Message
                  </Button>
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  💡 Click "Copy Message" button, then paste in WhatsApp to send to guest
                </p>
              </div>
            </div>
          )}
          
          <DialogFooter>
            <Button 
              onClick={() => {
                setShowWhatsAppModal(false);
                setCreatedBookingData(null);
              }}
              className="bg-emerald-500 hover:bg-emerald-600"
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== DELETE CONFIRMATION DIALOG ===== */}
      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent data-testid="delete-confirm-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <WarningCircle size={24} weight="fill" />
              Permanently Delete Booking?
            </DialogTitle>
          </DialogHeader>
          {bookingToDelete && (
            <div className="space-y-4 py-4">
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl">
                <p className="font-semibold text-red-900">{bookingToDelete.guest_name}</p>
                <p className="text-sm text-red-700">Booking #{bookingToDelete.booking_number}</p>
                <p className="text-sm text-red-700">Rooms: {getRoomDisplay(bookingToDelete)}</p>
                <p className="text-sm text-red-700">
                  {format(parseISO(bookingToDelete.check_in_date), "dd MMM yyyy")} - {format(parseISO(bookingToDelete.check_out_date), "dd MMM yyyy")}
                </p>
              </div>

              <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl">
                <div className="flex gap-2 items-start">
                  <WarningCircle size={20} className="text-amber-600 flex-shrink-0 mt-0.5" weight="bold" />
                  <div className="text-sm text-amber-900">
                    <p className="font-semibold mb-1">This action cannot be undone!</p>
                    <ul className="list-disc list-inside space-y-1 text-amber-800">
                      <li>Booking will be permanently removed from the database</li>
                      <li>All associated data (payments, refunds) will be deleted</li>
                      <li>Rooms will be freed for future bookings</li>
                      <li>This is NOT a cancellation - use Cancel for normal cancellations</li>
                    </ul>
                  </div>
                </div>
              </div>

              <p className="text-sm text-slate-600">
                <strong>Use this only for:</strong> Wrong entries, duplicate bookings, or test data that needs complete removal.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => {
                setShowDeleteConfirm(false);
                setBookingToDelete(null);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleDeleteBooking}
              variant="destructive"
              className="bg-red-600 hover:bg-red-700"
              data-testid="confirm-delete-btn"
            >
              <Trash size={16} className="mr-2" />
              Delete Permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== AMEND BOOKING DIALOG ===== */}
      {console.log("Rendering amend dialog, showAmend:", showAmend, "amendBooking:", amendBooking)}
      <Dialog open={showAmend} onOpenChange={(open) => {
        console.log("Amendment dialog onOpenChange called, open:", open);
        if (!open) {
          setAmendBooking(null);
          setAvailableRoomsForAmend([]);
        }
        setShowAmend(open);
      }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <NotePencil size={24} className="text-blue-500" />
              Amend Booking
            </DialogTitle>
          </DialogHeader>
          
          {amendBooking && (
            <div className="space-y-6 py-4">
              {/* Current Booking Info */}
              <div className="p-4 bg-slate-50 rounded-lg border">
                <h4 className="font-semibold text-sm mb-2">Current Booking</h4>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div><span className="text-slate-600">Booking:</span> <span className="font-medium">{amendBooking.booking_number}</span></div>
                  <div><span className="text-slate-600">Guest:</span> <span className="font-medium">{amendBooking.guest_name}</span></div>
                  <div><span className="text-slate-600">Check-in:</span> {format(parseISO(amendBooking.check_in_date), "dd MMM yyyy")}</div>
                  <div><span className="text-slate-600">Check-out:</span> {format(parseISO(amendBooking.check_out_date), "dd MMM yyyy")}</div>
                  <div><span className="text-slate-600">Rooms:</span> {amendBooking.room_numbers?.join(", ")}</div>
                  <div><span className="text-slate-600">Amount:</span> <span className="font-medium">{fmtINR(amendBooking.total_amount, 0)}</span></div>
                </div>
              </div>

              {/* Amendment Form */}
              <div className="space-y-4">
                <h4 className="font-semibold text-sm">Amend Details</h4>
                
                {/* Dates */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Check-in Date</Label>
                    <Popover open={amendCheckInOpen} onOpenChange={setAmendCheckInOpen}>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="w-full mt-1 justify-start text-left font-normal">
                          <CalendarBlank size={18} className="mr-2" />
                          {amendForm.check_in_date ? format(amendForm.check_in_date, "dd MMM yyyy") : "Select date"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={amendForm.check_in_date}
                          onSelect={(date) => {
                            setAmendForm({...amendForm, check_in_date: date, check_out_date: null, room_ids: []});
                            setAmendCheckInOpen(false);
                            if (date && amendForm.check_out_date) {
                              fetchAvailableRoomsForAmend(date, amendForm.check_out_date, amendBooking.id);
                            }
                          }}
                          disabled={(date) => date < new Date(new Date().setHours(0,0,0,0))}
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                  
                  <div>
                    <Label>Check-out Date</Label>
                    <Popover open={amendCheckOutOpen} onOpenChange={setAmendCheckOutOpen}>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className="w-full mt-1 justify-start text-left font-normal" disabled={!amendForm.check_in_date}>
                          <CalendarBlank size={18} className="mr-2" />
                          {amendForm.check_out_date ? format(amendForm.check_out_date, "dd MMM yyyy") : "Select date"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={amendForm.check_out_date}
                          onSelect={(date) => {
                            setAmendForm({...amendForm, check_out_date: date});
                            setAmendCheckOutOpen(false);
                            if (amendForm.check_in_date && date) {
                              fetchAvailableRoomsForAmend(amendForm.check_in_date, date, amendBooking.id);
                            }
                          }}
                          disabled={(date) => !amendForm.check_in_date || date <= amendForm.check_in_date}
                        />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>

                {/* Room Selection */}
                {loadingRoomsForAmend ? (
                  <div className="text-center py-4 text-slate-500">Loading available rooms...</div>
                ) : availableRoomsForAmend.length > 0 ? (
                  <div>
                    <Label>Select Rooms ({amendForm.room_ids.length} selected)</Label>
                    <div className="grid grid-cols-3 gap-2 mt-2 max-h-48 overflow-y-auto p-2 border rounded">
                      {availableRoomsForAmend.map(room => (
                        <div
                          key={room.id}
                          onClick={() => {
                            const isSelected = amendForm.room_ids.includes(room.id);
                            setAmendForm({
                              ...amendForm,
                              room_ids: isSelected 
                                ? amendForm.room_ids.filter(id => id !== room.id)
                                : [...amendForm.room_ids, room.id],
                              num_rooms: isSelected ? amendForm.room_ids.length - 1 : amendForm.room_ids.length + 1
                            });
                          }}
                          className={`p-2 border rounded cursor-pointer text-center text-sm ${
                            amendForm.room_ids.includes(room.id) 
                              ? 'bg-blue-100 border-blue-500' 
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="font-medium">{room.room_number}</div>
                          <div className="text-xs text-slate-600">{room.category}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : amendForm.check_in_date && amendForm.check_out_date ? (
                  <div className="text-center py-4 text-slate-500">No rooms available for selected dates</div>
                ) : null}

                {/* Party Composition */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Total Members</Label>
                    <Input
                      type="number"
                      min="1"
                      value={amendForm.total_members}
                      onChange={(e) => {
                        const count = parseInt(e.target.value) || 1;
                        const newAges = Array(count).fill(0).map((_, i) => amendForm.member_ages[i] || 0);
                        setAmendForm({...amendForm, total_members: count, member_ages: newAges});
                      }}
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label>Member Ages (comma-separated)</Label>
                    <Input
                      value={amendForm.member_ages.join(", ")}
                      onChange={(e) => {
                        const ages = e.target.value.split(",").map(a => parseInt(a.trim()) || 0);
                        setAmendForm({...amendForm, member_ages: ages});
                      }}
                      placeholder="30, 28, 5, 3"
                      className="mt-1"
                    />
                  </div>
                </div>

                {/* Cost Analysis */}
                {amendForm.room_ids.length > 0 && amendForm.check_in_date && amendForm.check_out_date && (
                  <div className="p-4 bg-slate-50 rounded-lg border">
                    <h4 className="font-semibold text-sm mb-2">Cost Analysis</h4>
                    {(() => {
                      const cost = calculateAmendmentCost();
                      return (
                        <div className="space-y-1 text-sm">
                          <div className="flex justify-between">
                            <span>Current Amount:</span>
                            <span className="font-medium">{fmtINR(cost.oldTotal, 0)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>New Amount ({cost.nights} nights):</span>
                            <span className="font-medium">{fmtINR(cost.newTotal, 0)}</span>
                          </div>
                          <div className={`flex justify-between pt-2 border-t font-semibold ${
                            cost.difference > 0 ? 'text-red-600' : cost.difference < 0 ? 'text-green-600' : ''
                          }`}>
                            <span>Difference:</span>
                            <span>{cost.difference > 0 ? '+' : ''}{fmtINR(cost.difference, 0)}</span>
                          </div>
                          {cost.difference > 0 && (
                            <p className="text-xs text-amber-600 mt-2">⚠️ Additional advance payment required</p>
                          )}
                          {cost.difference < 0 && (
                            <div className="mt-2 p-2 bg-green-50 rounded border border-green-200">
                              <p className="text-xs text-green-700 font-medium">✓ Amount reduced by {fmtINR(Math.abs(cost.difference), 0)}</p>
                              <p className="text-xs text-green-600 mt-1">This refund will be deducted from the final checkout bill</p>
                            </div>
                          )}
                          {cost.difference === 0 && (
                            <p className="text-xs text-blue-600 mt-2">✓ No payment change required</p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Payment Section (if cost increased) */}
                {calculateAmendmentCost().difference > 0 && (
                  <div className="space-y-3 p-4 border rounded-lg">
                    <h4 className="font-semibold text-sm">Additional Payment</h4>
                    <div>
                      <Label>Additional Advance (₹)</Label>
                      <Input
                        type="number"
                        min="0"
                        value={amendForm.additional_advance}
                        onChange={(e) => setAmendForm({...amendForm, additional_advance: parseFloat(e.target.value) || 0})}
                        className="mt-1"
                      />
                      <p className="text-xs text-slate-500 mt-1">Required: {fmtINR(calculateAmendmentCost().difference, 0)}</p>
                    </div>
                    
                    <div>
                      <Label>Payment Mode</Label>
                      <Select value={amendForm.payment_mode} onValueChange={(v) => setAmendForm({...amendForm, payment_mode: v, payment_id: ""})}>
                        <SelectTrigger className="mt-1">
                          <SelectValue placeholder="Select payment mode" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Cash">Cash</SelectItem>
                          <SelectItem value="UPI">UPI</SelectItem>
                          <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {amendForm.payment_mode === "UPI" && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label>UPI ID</Label>
                          <Input value={amendForm.upi_id} onChange={(e) => setAmendForm({...amendForm, upi_id: e.target.value})} className="mt-1" />
                        </div>
                        <div>
                          <Label>UPI Phone</Label>
                          <Input value={amendForm.upi_phone} onChange={(e) => setAmendForm({...amendForm, upi_phone: e.target.value})} className="mt-1" />
                        </div>
                      </div>
                    )}

                    {amendForm.payment_mode === "Bank Transfer" && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label>Bank Name</Label>
                          <Input value={amendForm.bank_name} onChange={(e) => setAmendForm({...amendForm, bank_name: e.target.value})} className="mt-1" />
                        </div>
                        <div>
                          <Label>Account Number</Label>
                          <Input value={amendForm.bank_account} onChange={(e) => setAmendForm({...amendForm, bank_account: e.target.value})} className="mt-1" />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Amendment Reason */}
                <div>
                  <Label>Reason for Amendment (Optional)</Label>
                  <Textarea
                    value={amendForm.amendment_reason}
                    onChange={(e) => setAmendForm({...amendForm, amendment_reason: e.target.value})}
                    placeholder="e.g., Guest requested date change"
                    className="mt-1"
                    rows={2}
                  />
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAmend(false)}>Cancel</Button>
            <Button 
              onClick={handleAmendBooking}
              className="bg-blue-500 hover:bg-blue-600"
              disabled={!amendForm.check_in_date || !amendForm.check_out_date || amendForm.room_ids.length === 0}
            >
              Confirm Amendment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mix & Match Room Segment Selector Dialog */}
      <Dialog open={showRoomSegmentSelector} onOpenChange={setShowRoomSegmentSelector}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarBlank size={24} className="text-blue-500" />
              Mix & Match Rooms - Smart Room Allocation
            </DialogTitle>
          </DialogHeader>
          
          {bookingForm.check_in_date && bookingForm.check_out_date && (
            <RoomSegmentSelector
              checkInDate={bookingForm.check_in_date}
              checkOutDate={bookingForm.check_out_date}
              numRooms={bookingForm.num_rooms}
              isOrg={bookingForm.is_org}
              settings={settings}
              onAccept={(segmentData) => {
                setBookingForm({
                  ...bookingForm,
                  room_segments: segmentData.room_segments,
                  has_room_changes: segmentData.has_room_changes,
                  room_ids: [] // Clear traditional room_ids when using segments
                });
                setUseSegmentedBooking(true);
                setShowRoomSegmentSelector(false);
                toast.success('Room combination selected successfully!');
              }}
              onCancel={() => setShowRoomSegmentSelector(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* ===== STAY EXTENSION DIALOG ===== */}
      <Dialog open={showExtendDialog} onOpenChange={(open) => { if (!open) { setShowExtendDialog(false); setExtensionPlan(null); setShowExtensionConfirm(false); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowsOut size={20} className="text-emerald-600" />
              Extend Stay — {selectedBooking?.guest_name}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="p-3 bg-slate-50 rounded-lg text-sm space-y-1">
              <div className="flex justify-between"><span className="text-slate-500">Current room(s):</span><span className="font-medium">{selectedBooking?.room_numbers?.join(", ")}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Current checkout:</span><span className="font-medium">{selectedBooking?.check_out_date && format(parseISO(selectedBooking.check_out_date), "dd MMM yyyy")}</span></div>
            </div>

            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1">New Checkout Date</label>
              <input type="date"
                min={selectedBooking?.check_out_date ? (() => { const d = new Date(selectedBooking.check_out_date); d.setDate(d.getDate() + 1); return d.toISOString().split("T")[0]; })() : ""}
                value={extendNewCheckOut}
                onChange={e => { setExtendNewCheckOut(e.target.value); setExtensionPlan(null); setShowExtensionConfirm(false); }}
                className="earms-input w-full" />
            </div>

            {extensionPlan && (
              <div className={`p-3 rounded-lg border text-sm ${
                extensionPlan.status === "impossible" ? "bg-red-50 border-red-200 text-red-700" :
                extensionPlan.status === "other_room" ? "bg-amber-50 border-amber-200 text-amber-800" :
                "bg-emerald-50 border-emerald-200 text-emerald-800"
              }`}>
                <div className="flex items-start gap-2">
                  {extensionPlan.status === "impossible" ? <Warning size={16} className="mt-0.5 shrink-0" /> :
                   extensionPlan.status === "other_room" ? <Warning size={16} className="mt-0.5 shrink-0" /> :
                   <CheckCircle size={16} className="mt-0.5 shrink-0" />}
                  <span>{extensionPlan.message}</span>
                </div>
              </div>
            )}

            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setShowExtendDialog(false)}>Cancel</Button>
              <Button onClick={handlePlanExtension} disabled={!extendNewCheckOut || extensionPlanLoading}
                className="bg-emerald-600 hover:bg-emerald-700 text-white">
                {extensionPlanLoading ? <><SpinnerGap size={16} className="animate-spin mr-1" />Checking...</> : "Check Availability"}
              </Button>
              {extensionPlan && extensionPlan.status !== "impossible" && (
                <Button onClick={() => setShowExtensionConfirm(true)}
                  className="bg-blue-600 hover:bg-blue-700 text-white">
                  Review & Confirm
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ===== EXTENSION CONFIRMATION DIALOG ===== */}
      <Dialog open={showExtensionConfirm} onOpenChange={setShowExtensionConfirm}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClockCounterClockwise size={20} className="text-blue-600" />
              Confirm Extension Amendments
            </DialogTitle>
          </DialogHeader>

          {extensionPlan && (
            <div className="space-y-4">
              {extensionPlan.status === "shifted" && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
                  <Warning size={14} className="inline mr-1" />
                  {extensionPlan.proposed_amendments.length - 1} other booking(s) will be reassigned to different rooms to accommodate this extension.
                </div>
              )}
              {extensionPlan.status === "other_room" && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
                  <Warning size={14} className="inline mr-1" />
                  Guest must move to a different room for the extension period. Room segments will be created.
                </div>
              )}

              <div className="space-y-3">
                {extensionPlan.proposed_amendments.map((amend, idx) => (
                  <div key={idx} className={`p-4 rounded-xl border ${amend.change_type === "extension" || amend.change_type === "extension_room_change" ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <span className="font-semibold text-slate-800">{amend.guest_name}</span>
                        <span className="text-xs text-slate-500 ml-2">#{amend.booking_number}</span>
                      </div>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded uppercase ${amend.change_type === "extension" || amend.change_type === "extension_room_change" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                        {amend.change_type === "extension" ? "Extension" : amend.change_type === "extension_room_change" ? "Extension (Room Move)" : "Room Reassignment"}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      {(amend.change_type === "extension" || amend.change_type === "extension_room_change") && (
                        <>
                          <div className="text-slate-500">Checkout</div>
                          <div className="flex items-center gap-1 font-medium">
                            {format(parseISO(amend.old_check_out), "dd MMM yyyy")}
                            <ArrowRight size={12} className="text-slate-400" />
                            <span className="text-emerald-700">{format(parseISO(amend.new_check_out), "dd MMM yyyy")}</span>
                          </div>
                        </>
                      )}
                      {amend.change_type === "extension_room_change" && (
                        <>
                          <div className="text-slate-500">Extension Room(s)</div>
                          <div className="font-medium text-blue-700">{amend.extension_room_numbers?.join(", ")}</div>
                        </>
                      )}
                      {amend.change_type === "room_reassignment" && (
                        <>
                          <div className="text-slate-500">Room</div>
                          <div className="flex items-center gap-1 font-medium">
                            {amend.old_room_numbers?.join(", ")}
                            <ArrowRight size={12} className="text-slate-400" />
                            <span className="text-amber-700">{amend.new_room_numbers?.join(", ")}</span>
                          </div>
                          <div className="text-slate-500">Dates</div>
                          <div className="text-slate-700">{format(parseISO(amend.check_in_date), "dd MMM")} – {format(parseISO(amend.check_out_date), "dd MMM yyyy")}</div>
                        </>
                      )}
                      <div className="text-slate-500">Amount</div>
                      <div className="flex items-center gap-1 font-medium">
                        {fmtINR(amend.old_total, 0)}
                        <ArrowRight size={12} className="text-slate-400" />
                        <span className={amend.new_total > amend.old_total ? "text-red-600" : amend.new_total < amend.old_total ? "text-green-600" : "text-slate-700"}>
                          {fmtINR(amend.new_total, 0)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <p className="text-xs text-slate-500">All amended bookings will receive an AMENDED tag. Changes are recorded in the amendment log.</p>

              <div className="flex gap-2 justify-end pt-2">
                <Button variant="outline" onClick={() => setShowExtensionConfirm(false)}>Go Back</Button>
                <Button onClick={handleConfirmExtension} disabled={extensionConfirmLoading}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white">
                  {extensionConfirmLoading ? <><SpinnerGap size={16} className="animate-spin mr-1" />Applying...</> : "Confirm All Amendments"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

    </div>
  );
}
